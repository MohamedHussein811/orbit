// App Store Connect: node tools/ios/store.mjs status | draft <version> <build>
// A draft gets the build and the text of ios/store-text.json. It is not sent to review.
import crypto from "node:crypto";
import fs from "node:fs";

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

async function call(method, path, data) {
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, {
    method,
    headers: { authorization: auth, "content-type": "application/json" },
    body: data && JSON.stringify({ data }),
  });
  const text = await response.text();
  const answer = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(`${method} ${path.split("?")[0]}: ${response.status} ${answer.errors?.map((error) => `${error.code}: ${error.detail}`).join("; ")}`);
  return answer;
}
const get = (path) => call("GET", path);

const app = (await get(`apps?filter[bundleId]=${bundleId}`)).data[0];
console.log("app", app.id, app.attributes.name, app.attributes.primaryLocale);

async function draft(versionString, buildNumber) {
  const build = (await get(`builds?filter[app]=${app.id}&filter[version]=${buildNumber}&filter[preReleaseVersion.version]=${versionString}`)).data[0];
  if (build?.attributes.processingState !== "VALID") throw new Error(`no usable build ${buildNumber} of ${versionString}`);
  const versions = (await get(`apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
  const version =
    versions.find(({ attributes }) => attributes.versionString === versionString) ??
    (await call("POST", "appStoreVersions", {
      type: "appStoreVersions",
      attributes: { platform: "IOS", versionString, releaseType: "MANUAL" },
      relationships: { app: { data: { type: "apps", id: app.id } } },
    })).data;
  if (version.attributes.appVersionState !== "PREPARE_FOR_SUBMISSION") throw new Error(`${versionString} is ${version.attributes.appVersionState}`);
  await call("PATCH", `appStoreVersions/${version.id}/relationships/build`, { type: "builds", id: build.id });
  const text = JSON.parse(fs.readFileSync("ios/store-text.json", "utf8"));
  for (const { id } of (await get(`appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data) {
    await call("PATCH", `appStoreVersionLocalizations/${id}`, { type: "appStoreVersionLocalizations", id, attributes: text });
  }
  console.log("draft", versionString, "has build", (await get(`appStoreVersions/${version.id}/build`)).data.attributes.version);
}
if (process.argv[2] === "draft") await draft(process.argv[3], process.argv[4]);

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
