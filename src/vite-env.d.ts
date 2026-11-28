/// <reference types="vite/client" />

declare module 'virtual:lazy-chunks' {
  const urls: Record<'backgrounds' | 'icons' | 'subjects', Record<string, string>>;
  export default urls;
}
