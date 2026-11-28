/// <reference types="vite/client" />

declare module 'virtual:lazy-chunks' {
  const urls: Record<import('./lazy.js').LazyGroup, Record<string, string>>;
  export default urls;
}
