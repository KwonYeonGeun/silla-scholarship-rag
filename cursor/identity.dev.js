// Cursor app identity: the simulated viewer for local development. Yours to edit.
// While neither CURSOR_APP_ID nor VERCEL is set, a request without the identity header reads as this viewer.
// The viewer is invented. Change the fields to see another role or email, or set DEV_VIEWER to null for the signed-out state.
// Never write a real person's identity here.
// This .js file is what the generated helper imports. Keep cursor/identity.dev.ts identical if you change it.

export const DEV_VIEWER = {
  sub: "user:dev",
  email: "dev@example.com",
  name: "Dev Viewer",
  teamId: 1,
  teamRole: "admin",
};
