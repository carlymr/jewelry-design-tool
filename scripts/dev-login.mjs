#!/usr/bin/env node
// Local sign-in without Google, for testing in an automated browser.
//
//   node scripts/dev-login.mjs                  sign in as the test account
//   node scripts/dev-login.mjs --email you@…    sign in as an existing account
//                                               (refused if there is none)
//   node scripts/dev-login.mjs --port 3001      when the dev server isn't on 3000
//
// Prints a one-time link (valid for an hour) that signs the browser that opens
// it into the dev server on localhost. Nothing in the app knows about this:
// the link comes from Supabase's admin API, using the project's service key,
// which is fetched with the SUPABASE_ACCESS_TOKEN in .env.local for the length
// of this run and never written anywhere. So it works only on a machine that
// holds that token, and only ever points at localhost.
//
// A SUPABASE_ACCESS_TOKEN or NEXT_PUBLIC_SUPABASE_URL already exported in the
// shell wins over the one in .env.local.
//
// The test account (TEST_EMAIL) is a separate user: row-level security keeps
// it away from the owner's inventory, designs and Etsy connection. It is
// created on first use. --email signs in as a real account with everything
// that account can do, so use it deliberately.

const TEST_EMAIL = "dev-test@example.com";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function arg(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const value = process.argv[i + 1];
  if (!value || value.startsWith("--")) fail(`${name} needs a value.`);
  return value;
}

try {
  process.loadEnvFile(".env.local");
} catch {
  fail("Can't read .env.local. Run this from the repository root.");
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const accessToken = process.env.SUPABASE_ACCESS_TOKEN;
if (!url || !accessToken) {
  fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_ACCESS_TOKEN in .env.local.");
}
const ref = new URL(url).hostname.split(".")[0];
const email = (arg("--email") ?? TEST_EMAIL).toLowerCase();
const port = Number(arg("--port") ?? 3000);
if (!Number.isInteger(port) || port < 1) fail("--port must be a port number.");
const redirectTo = `http://localhost:${port}/`;

// The service key, held in memory only.
const keysRes = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, {
  headers: { Authorization: `Bearer ${accessToken}` },
});
if (!keysRes.ok) fail(`Couldn't read the project's API keys (${keysRes.status}).`);
const serviceKey = (await keysRes.json()).find((k) => k.name === "service_role")?.api_key;
if (!serviceKey) fail("The project has no service_role key to sign with.");

const admin = (path, body) =>
  fetch(`${url}/auth/v1/admin/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });

if (email === TEST_EMAIL) {
  // Created once; "already registered" on every later run is expected.
  const res = await admin("users", { email, email_confirm: true });
  if (!res.ok && res.status !== 422) {
    fail(`Couldn't create the test account (${res.status}): ${await res.text()}`);
  }
}

// Asking for a link to an unknown address would sign it up, so a mistyped
// --email would quietly create an account. Only sign in to one that exists.
const usersRes = await admin("users?per_page=1000");
if (!usersRes.ok) fail(`Couldn't list the project's accounts (${usersRes.status}).`);
const { users = [] } = await usersRes.json();
if (!users.some((u) => u.email?.toLowerCase() === email)) {
  fail(`No account with the address ${email}. Check the spelling.`);
}

const linkRes = await admin("generate_link", { type: "magiclink", email, redirect_to: redirectTo });
if (!linkRes.ok) {
  fail(`Couldn't make a sign-in link for ${email} (${linkRes.status}): ${await linkRes.text()}`);
}
const link = (await linkRes.json()).action_link;
if (!link) fail("Supabase returned no sign-in link.");
// Supabase falls back to the production site when it doesn't accept the
// redirect; never hand out a link that signs in anywhere but localhost.
if (new URL(link).searchParams.get("redirect_to") !== redirectTo) {
  fail(`Supabase didn't accept ${redirectTo} as a redirect. Add it to the project's allowed redirect URLs.`);
}

console.error(`One-time sign-in link for ${email}, valid for an hour:`);
console.log(link);
