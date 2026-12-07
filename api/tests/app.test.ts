import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app';

describe('app', () => {
  it('assembles and returns the default 404 for unknown routes (no route listeners yet)', async () => {
    const response = await request(app).get('/definitely-not-a-route');
    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toContain('text/html');
  });
});
