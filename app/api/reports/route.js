import { NextResponse } from 'next/server';
import { supabase } from '../../../lib/supabase';
import { getSessionToken } from '../../../lib/auth.server';

export async function GET(req) {
  const token = getSessionToken();
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const limit = Math.min(parseInt(searchParams.get('limit') || '10'), 50);
  const offset = Math.max(parseInt(searchParams.get('offset') || '0'), 0);

  const { data, error, count } = await supabase
    .from('reports')
    .select('*', { count: 'exact' })
    .order('time', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ reports: data ?? [], total: count ?? 0, offset, limit });
}

export async function DELETE(req) {
  const token = getSessionToken();
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const idsParam = searchParams.get('ids');
  const id = searchParams.get('id');

  // Bulk delete: ids=1,2,3
  if (idsParam) {
    const ids = idsParam.split(',').map(s => s.trim()).filter(Boolean);
    if (ids.length === 0) return NextResponse.json({ error: 'No ids provided' }, { status: 400 });

    // Fetch all image_urls for these ids
    const { data: reports, error: fetchErr } = await supabase
      .from('reports')
      .select('id, image_url')
      .in('id', ids);

    if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });

    // Delete images from storage
    const filePaths = (reports ?? [])
      .filter(r => r.image_url)
      .map(r => {
        const url = new URL(r.image_url);
        const pathParts = url.pathname.split('/');
        const bucketIndex = pathParts.findIndex(p => p === 'reports');
        if (bucketIndex !== -1) {
          return pathParts.slice(bucketIndex + 1).join('/');
        }
        return null;
      })
      .filter(Boolean);

    if (filePaths.length > 0) {
      const { error: storageErr } = await supabase.storage.from('reports').remove(filePaths);
      if (storageErr) {
        console.error('Storage bulk delete error:', storageErr);
      }
    }

    // Delete records from database
    const { error: deleteErr } = await supabase
      .from('reports')
      .delete()
      .in('id', ids);

    if (deleteErr) return NextResponse.json({ error: deleteErr.message }, { status: 500 });

    return NextResponse.json({ ok: true, deleted: ids.length });
  }

  // Single delete (backward compatible)
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  const { data: report, error: fetchErr } = await supabase
    .from('reports')
    .select('image_url')
    .eq('id', id)
    .single();

  if (fetchErr || !report) {
    return NextResponse.json({ error: 'Record not found' }, { status: 404 });
  }

  if (report.image_url) {
    const url = new URL(report.image_url);
    const pathParts = url.pathname.split('/');
    const bucketIndex = pathParts.findIndex(p => p === 'reports');
    if (bucketIndex !== -1) {
      const filePath = pathParts.slice(bucketIndex + 1).join('/');
      const { error: storageErr } = await supabase.storage.from('reports').remove([filePath]);
      if (storageErr) {
        console.error('Storage delete error:', storageErr);
      }
    }
  }

  const { error: deleteErr } = await supabase
    .from('reports')
    .delete()
    .eq('id', id);

  if (deleteErr) return NextResponse.json({ error: deleteErr.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}

export async function POST(req) {
  const deviceKey = req.headers.get('x-device-key');
  if (deviceKey !== process.env.DEVICE_API_KEY) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const form = await req.formData();
  const time = form.get('time');
  const status = form.get('status');
  const image = form.get('image');

  if (!time || !status || !image) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  }

  const buffer = Buffer.from(await image.arrayBuffer());
  const fileName = `reports/${Date.now()}_${image.name.replace(/\s+/g, '_')}`;

  const { error: upErr } = await supabase.storage
    .from('reports')
    .upload(fileName, buffer, { contentType: image.type, cacheControl: '3600' });

  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  const { data: pub } = supabase.storage.from('reports').getPublicUrl(fileName);

  const { error: dbErr } = await supabase
    .from('reports')
    .insert({ time, status, image_url: pub.publicUrl });

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  return NextResponse.json({ ok: true, imageUrl: pub.publicUrl });
}
