// what api/users.go puts in the signed cookie, as loaders, actions and
// middleware.ts receive it
declare module "borgo-framework" {
  interface Session {
    userId: number;
    username: string;
    displayName: string;
    // the language chosen in settings; absent follows the browser
    lang?: string;
    // signed in by the identity provider, not by a password
    sso?: boolean;
  }
}

declare global {
  interface Window {
    piazzaPhase?: { modes: string[]; get(): string; set(mode: string): void };
  }
}

export {};
