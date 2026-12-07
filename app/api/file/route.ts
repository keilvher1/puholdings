import { type NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { getSession, getPortalSession } from '@/lib/auth'
import { isSafePathname } from '@/lib/upload'
import { getDb } from '@/lib/db'
import { parseMessengerPathname } from '@/lib/messenger-files'
import { hasMoarokSession } from '@/lib/moarok'

// Derive a human-friendly filename from a stored pathname like
// "news/1716800000000-보고서.docx" -> "보고서.docx".
function deriveFilename(pathname: string): string {
  const base = pathname.split('/').pop() || pathname
  return base.replace(/^\d+-/, '')
}

// submissions/ 프리픽스는 입주기업 제출물 — 관리자이거나, 포털 세션의
// 본인 tenant 프리픽스(submissions/{tenant_id}/)일 때만 접근 허용.
// previews/ 는 변환된 미리보기 PDF — 원본(source_pathname)의 접근 권한을 그대로 상속한다.
// 그 외 경로(news/, programs/ 공고 첨부 등)는 기존처럼 공개 프록시.
async function canAccessSubmission(pathname: string): Promise<boolean> {
  const adminSession = await getSession()
  if (adminSession) return true
  const portalSession = await getPortalSession()
  return !!portalSession && pathname.startsWith(`submissions/${portalSession.tenant_id}/`)
}

// 공개 페이지에서 그대로 노출되는 프리픽스 — CDN에 캐시해도 되는 것들.
// 이 목록에 없는 경로는 절대 public 캐시 헤더를 붙이지 않는다.
const PUBLIC_PREFIXES = ['news/', 'popups/', 'portfolio/', 'content/']

function isPublicAsset(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))
}

// messenger/{room_id}/… — 사내 메신저 첨부. 관리자·포털 세션 → 메신저 멤버 → 그 방 참여자만.
// 방을 나가거나 강퇴되면 더 이상 열 수 없다. 형식이 어긋난 messenger/ 경로는 모두 차단.
// 삭제되지 않은 그 방 메시지가 첨부로 가리키는 파일만 연다 — 메시지를 지우면 주소를 알아도 못 받는다.
async function canAccessMessenger(pathname: string): Promise<boolean> {
  const parsed = parseMessengerPathname(pathname)
  if (!parsed) return false
  const sql = getDb()
  if (!sql) return false
  try {
    const { getMessengerMember } = await import('@/lib/messenger-auth')
    const member = await getMessengerMember()
    if (!member) return false
    const rows = await sql`
      SELECT 1 FROM messenger_room_members rm
      WHERE rm.room_id = ${parsed.roomId} AND rm.member_id = ${member.id}
        AND EXISTS (
          SELECT 1 FROM messenger_messages m
          WHERE m.room_id = ${parsed.roomId} AND m.deleted_at IS NULL
            AND m.attachments @> jsonb_build_array(jsonb_build_object('pathname', ${pathname}::text))
        )
    `
    return rows.length > 0
  } catch (error) {
    console.error('messenger file access check error:', error)
    return false
  }
}

async function canAccess(pathname: string, request: NextRequest): Promise<boolean> {
  // moarok/ — 모아록 공유 공간 파일(회의 사진·영수증·카드 사용내역서). 접속 비밀번호를 넣은 브라우저만.
  if (pathname.startsWith('moarok/')) {
    return hasMoarokSession(request)
  }
  if (pathname.startsWith('messenger/')) {
    return canAccessMessenger(pathname)
  }
  if (pathname.startsWith('submissions/')) {
    return canAccessSubmission(pathname)
  }
  // desktop/ — 데스크톱 앱 설치 파일. 전용 다운로드 라우트가 있지만 이 프록시로도 관리자만.
  if (pathname.startsWith('desktop/')) {
    return !!(await getSession())
  }
  // billing/ — 계량기 판독 원본 사진 등 내부 정산 자료. 관리자만.
  if (pathname.startsWith('billing/')) {
    return !!(await getSession())
  }
  // expenses/ — 사업비 정산 증빙(영수증·카드전표 등)과 사업 자료. 관리자만.
  if (pathname.startsWith('expenses/')) {
    return !!(await getSession())
  }
  // invoices/{period}/{tenant_id}.pdf — 관리자이거나 본인 기업만.
  if (pathname.startsWith('invoices/')) {
    const adminSession = await getSession()
    if (adminSession) return true
    const portalSession = await getPortalSession()
    if (!portalSession) return false
    const seg = pathname.split('/').pop() || ''
    const ownerId = Number(seg.replace(/\.pdf$/, ''))
    return Number.isInteger(ownerId) && ownerId === portalSession.tenant_id
  }
  // 미리보기 PDF는 원본 파일의 접근 권한을 상속 — submissions 원본이면 동일하게 보호
  if (pathname.startsWith('previews/')) {
    const sql = getDb()
    if (!sql) return false
    try {
      const rows = await sql`
        SELECT source_pathname FROM file_conversions WHERE preview_pathname = ${pathname}
      `
      const source: string | undefined = rows[0]?.source_pathname
      // 매핑을 못 찾으면 안전하게 차단
      if (!source) return false
      if (source.startsWith('submissions/')) return canAccessSubmission(source)
      if (source.startsWith('expenses/')) return !!(await getSession())
      return true
    } catch (error) {
      console.error('preview access check error:', error)
      return false
    }
  }
  return true
}

export async function GET(request: NextRequest) {
  try {
    const pathname = request.nextUrl.searchParams.get('pathname')
    const wantsDownload = request.nextUrl.searchParams.get('download') !== null
    const overrideName = request.nextUrl.searchParams.get('name')

    if (!pathname) {
      return NextResponse.json({ error: 'Missing pathname' }, { status: 400 })
    }

    // '..' 등 경로 이동은 URL 정규화로 프리픽스 검사를 우회할 수 있으므로 전면 거부
    if (!isSafePathname(pathname)) {
      return new NextResponse('Not found', { status: 404 })
    }

    if (!(await canAccess(pathname, request))) {
      return new NextResponse('Not found', { status: 404 })
    }

    const result = await get(pathname, {
      access: 'private',
      ifNoneMatch: request.headers.get('if-none-match') ?? undefined,
    })

    if (!result) {
      return new NextResponse('Not found', { status: 404 })
    }

    // 업로드 경로는 `{folder}/{timestamp}-{name}` 이라 같은 URL의 내용이 바뀌지 않는다.
    // 따라서 공개 자산은 immutable로 길게 캐시해도 안전하다(s-maxage가 있어야 CDN이 캐시한다).
    // 비공개 자산은 절대 CDN에 올리면 안 되므로 기존 private, no-cache를 유지한다.
    // moarok/files/{sha256}.* 는 내용 해시 이름이라 바뀌지 않는다 — 브라우저에만 오래 두고 CDN에는 올리지 않는다.
    const cacheControl = isPublicAsset(pathname)
      ? 'public, max-age=31536000, s-maxage=31536000, immutable'
      : pathname.startsWith('moarok/files/')
        ? 'private, max-age=31536000, immutable'
        : 'private, no-cache'

    // Blob hasn't changed — tell the browser to use its cached copy
    if (result.statusCode === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: result.blob.etag,
          'Cache-Control': cacheControl,
        },
      })
    }

    const headers: Record<string, string> = {
      'Content-Type': result.blob.contentType,
      ETag: result.blob.etag,
      'Cache-Control': cacheControl,
      // 업로드된 파일이 다른 타입으로 해석돼 실행되지 않도록
      'X-Content-Type-Options': 'nosniff',
    }

    if (wantsDownload) {
      const filename = overrideName || deriveFilename(pathname)
      // RFC 5987 encoding so non-ASCII (e.g. Korean) filenames download correctly.
      const encoded = encodeURIComponent(filename)
      headers['Content-Disposition'] = `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`
    }

    return new NextResponse(result.stream, { headers })
  } catch (error) {
    console.error('Error serving file:', error)
    return NextResponse.json({ error: 'Failed to serve file' }, { status: 500 })
  }
}
