import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/seo/site';

const LAST_MODIFIED = new Date('2026-12-05T00:00:00.000Z');

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();

  return [
    {
      url: `${siteUrl}/`,
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${siteUrl}/login`,
      lastModified: LAST_MODIFIED,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
  ];
}
