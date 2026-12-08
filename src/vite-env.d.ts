/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" in the web build (`--mode web`), which talks to malice-server. */
  readonly VITE_MALICE_WEB?: string;
}
