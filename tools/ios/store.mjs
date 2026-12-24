// App Store Connect: node tools/ios/store.mjs status
import crypto from "node:crypto";

const { ASC_KEY_ID: keyId, ASC_ISSUER_ID: issuer, ASC_KEY_P8_BASE64: key } = process.env;
const bundleId = "org.novatech.orbit";

function token() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "ES256", kid: keyId, typ: "JWT" })}.${part({ iss: issuer, iat: now, exp: now + 600, aud: "appstoreconnect-v1" })}`;
  const signature = crypto.sign("sha256", Buffer.from(body), { key: Buffer.from(key, "base64").toString(), dsaEncoding: "ieee-p1363" });
  return `${body}.${signature.toString("base64url")}`;
}
const auth = `Bearer ${token()}`;

async function get(path) {
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, { headers: { authorization: auth } });
  const answer = await response.json();
  if (!response.ok) throw new Error(`${path.split("?")[0]}: ${response.status} ${answer.errors?.map((error) => `${error.code}: ${error.title}`).join("; ")}`);
  return answer;
}

const app = (await get(`apps?filter[bundleId]=${bundleId}`)).data[0];
console.log("app", app.id, app.attributes.name, app.attributes.primaryLocale);
for (const version of (await get(`apps/${app.id}/appStoreVersions?limit=10`)).data) {
  const { versionString, appStoreState, appVersionState, releaseType } = version.attributes;
  console.log("version", versionString, appVersionState ?? appStoreState, releaseType);
  for (const { id, attributes: text } of (await get(`appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data) {
    const sets = (await get(`appStoreVersionLocalizations/${id}/appScreenshotSets`)).data.map((set) => set.attributes.screenshotDisplayType);
    console.log("  text", text.locale, "description", text.description?.length ?? 0, "what's new", text.whatsNew?.length ?? 0, "screenshots", sets.join(","));
  }
}
for (const { attributes: build } of (await get(`builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`)).data) {
  console.log("build", build.version, build.processingState, "uploaded", build.uploadedDate, "expired", build.expired, "encryption", build.usesNonExemptEncryption);
}
