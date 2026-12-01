const MAX_PAYLOAD_CHARS = 1_700_000;

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const configuredOrigins = (env.ALLOWED_ORIGIN || '*').split(',').map(value => value.trim());
  const allowOrigin = configuredOrigins.includes('*')
    ? '*'
    : configuredOrigins.includes(origin) ? origin : null;
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  });
  if (allowOrigin) headers.set('Access-Control-Allow-Origin', allowOrigin);
  return { headers, allowed: !origin || !!allowOrigin };
}

function jsonResponse(request, env, body, status = 200) {
  const { headers, allowed } = corsHeaders(request, env);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  if (!allowed) {
    return new Response(JSON.stringify({ error: 'Origin is not allowed.' }), { status: 403, headers });
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

async function getStoredData(db) {
  const row = await db.prepare(
    'SELECT projects_json, revision, updated_at FROM case_study_data WHERE id = 1'
  ).first();
  if (!row) return { projects: null, revision: null, updatedAt: null };
  return {
    projects: JSON.parse(row.projects_json),
    revision: row.revision,
    updatedAt: row.updated_at
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      const { headers, allowed } = corsHeaders(request, env);
      return new Response(null, { status: allowed ? 204 : 403, headers });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/api/data') {
      return jsonResponse(request, env, { error: 'Not found.' }, 404);
    }
    if (request.method !== 'GET' && request.method !== 'PUT') {
      return jsonResponse(request, env, { error: 'Method not allowed.' }, 405);
    }
    if (!env.UX_SYNC_TOKEN) {
      return jsonResponse(request, env, { error: 'Worker sync token is not configured.' }, 503);
    }
    const suppliedToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!constantTimeEqual(suppliedToken, env.UX_SYNC_TOKEN)) {
      return jsonResponse(request, env, { error: 'Unauthorized.' }, 401);
    }
    if (!env.UX_DATA_DB) {
      return jsonResponse(request, env, { error: 'D1 database binding is not configured.' }, 503);
    }

    if (request.method === 'GET') {
      try {
        return jsonResponse(request, env, await getStoredData(env.UX_DATA_DB));
      } catch (error) {
        console.error('Unable to read stored case study data:', error);
        return jsonResponse(request, env, { error: 'Unable to read stored data.' }, 500);
      }
    }

    let payload;
    try {
      const body = await request.text();
      if (body.length > MAX_PAYLOAD_CHARS) {
        return jsonResponse(request, env, { error: 'Data is too large for D1. Reduce embedded images and try again.' }, 413);
      }
      payload = JSON.parse(body);
    } catch (error) {
      return jsonResponse(request, env, { error: 'Request body must be valid JSON.' }, 400);
    }
    if (!payload || !Array.isArray(payload.projects) || payload.projects.length === 0) {
      return jsonResponse(request, env, { error: 'Projects must be a non-empty array.' }, 400);
    }
    if (payload.expectedRevision !== null &&
        (!Number.isInteger(payload.expectedRevision) || payload.expectedRevision < 1)) {
      return jsonResponse(request, env, { error: 'Expected revision must be a positive integer or null.' }, 400);
    }

    const projectsJson = JSON.stringify(payload.projects);
    const updatedAt = new Date().toISOString();
    try {
      let result;
      if (payload.expectedRevision === null) {
        result = await env.UX_DATA_DB.prepare(
          `INSERT INTO case_study_data (id, projects_json, revision, updated_at)
           VALUES (1, ?, 1, ?)
           ON CONFLICT(id) DO NOTHING`
        ).bind(projectsJson, updatedAt).run();
      } else {
        result = await env.UX_DATA_DB.prepare(
          `UPDATE case_study_data
           SET projects_json = ?, revision = revision + 1, updated_at = ?
           WHERE id = 1 AND revision = ?`
        ).bind(projectsJson, updatedAt, payload.expectedRevision).run();
      }

      if (!result.meta || result.meta.changes !== 1) {
        const latest = await getStoredData(env.UX_DATA_DB);
        return jsonResponse(request, env, {
          error: 'Data changed in another browser. Reload cloud data before saving again.',
          revision: latest.revision
        }, 409);
      }
      const saved = await getStoredData(env.UX_DATA_DB);
      return jsonResponse(request, env, saved);
    } catch (error) {
      console.error('Unable to save case study data:', error);
      return jsonResponse(request, env, { error: 'Unable to save data.' }, 500);
    }
  }
};
