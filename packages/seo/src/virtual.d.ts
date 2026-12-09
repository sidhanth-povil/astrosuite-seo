declare module 'virtual:astrosuite-seo/config' {
  const config: {
    site?: string;
    indexable: boolean;
    robots: false | { disallow?: string[]; sitemap?: string };
  };
  export default config;
}
