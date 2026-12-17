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
    // which of its person's sign-ins this browser is
    sid?: string;
    // a visitor of the demo (api/demo.go): the pages say so on every screen
    demo?: boolean;
  }
}

declare global {
  interface Window {
    piazzaPhase?: { modes: string[]; get(): string; set(mode: string): void; paint(): void };
  }
}

export {};
