import { NextRequest, NextResponse } from 'next/server';

function resolveBackendApiBase(): string {
  const raw = (process.env.BACKEND_API_URL || 'http://localhost:4000/api/v1').trim().replace(/\/+$/, '');
  return raw.endsWith('/api/v1') ? raw : `${raw}/api/v1`;
}

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const backendBase = resolveBackendApiBase();
  const targetUrl = `${backendBase}/${path.join('/')}${req.nextUrl.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== 'host' && lower !== 'content-length' && lower !== 'connection') {
      headers.set(key, value);
    }
  });

  const body =
    req.method !== 'GET' && req.method !== 'HEAD'
      ? await req.arrayBuffer()
      : undefined;

  const upstream = await fetch(targetUrl, {
    method: req.method,
    headers,
    body,
    redirect: 'manual',
  });

  const resHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower !== 'transfer-encoding' &&
      lower !== 'content-encoding' &&
      lower !== 'connection' &&
      lower !== 'set-cookie'
    ) {
      resHeaders.append(key, value);
    }
  });

  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    resHeaders.append('set-cookie', cookie);
  }
  if (setCookies.length === 0) {
    const fallbackCookie = upstream.headers.get('set-cookie');
    if (fallbackCookie) {
      resHeaders.append('set-cookie', fallbackCookie);
    }
  }

  const data = await upstream.arrayBuffer();
  return new NextResponse(data, {
    status: upstream.status,
    headers: resHeaders,
  });
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
