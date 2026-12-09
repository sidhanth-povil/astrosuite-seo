import config from 'virtual:astrosuite-seo/config';
import { buildRobotsTxt } from '../robots';

export const prerender = true;

export function GET() {
  const body = buildRobotsTxt({ site: config.site, indexable: config.indexable, ...config.robots });
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
