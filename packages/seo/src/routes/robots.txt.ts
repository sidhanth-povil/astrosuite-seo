import config from 'astrosuite-seo:config';
import { buildRobotsTxt } from '../robots.js';

export const prerender = true;

export function GET() {
  const robots = config.robots === false ? {} : config.robots;
  const body = buildRobotsTxt({ site: config.url, base: config.base, indexable: config.indexable, ...robots });
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
