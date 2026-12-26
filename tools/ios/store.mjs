// App Store Connect: node tools/ios/store.mjs status | draft <version> <build> | submit <version> <build> | release <version> <build>
// A draft gets the build and the text of ios/store-text.json. Only submit sends it to review;
// after approval it waits for a manual release.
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
    versions.find(({ attributes }) => attributes.versionString === versionString || attributes.appVersionState === "PREPARE_FOR_SUBMISSION") ??
    (await call("POST", "appStoreVersions", {
      type: "appStoreVersions",
      attributes: { platform: "IOS", versionString, releaseType: "MANUAL" },
      relationships: { app: { data: { type: "apps", id: app.id } } },
    })).data;
  if (version.attributes.appVersionState !== "PREPARE_FOR_SUBMISSION") throw new Error(`${versionString} is ${version.attributes.appVersionState}`);
  if (version.attributes.versionString !== versionString) {
    await call("PATCH", `appStoreVersions/${version.id}`, { type: "appStoreVersions", id: version.id, attributes: { versionString } });
  }
  await call("PATCH", `appStoreVersions/${version.id}/relationships/build`, { type: "builds", id: build.id });
  const text = JSON.parse(fs.readFileSync("ios/store-text.json", "utf8"));
  for (const { id } of (await get(`appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data) {
    await call("PATCH", `appStoreVersionLocalizations/${id}`, { type: "appStoreVersionLocalizations", id, attributes: text });
  }
  console.log("draft", versionString, "has build", (await get(`appStoreVersions/${version.id}/build`)).data.attributes.version);
}

async function submit(versionString, buildNumber) {
  const version = (await get(`apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`)).data.find(({ attributes }) => attributes.versionString === versionString);
  const { appVersionState, releaseType } = version?.attributes ?? {};
  if (appVersionState !== "PREPARE_FOR_SUBMISSION" || releaseType !== "MANUAL") throw new Error(`${versionString} is ${appVersionState}, ${releaseType}`);
  const build = (await get(`appStoreVersions/${version.id}/build`)).data?.attributes.version;
  if (build !== buildNumber) throw new Error(`${versionString} has build ${build}`);
  const open = (await get(`reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data[0];
  const submission = open ?? (await call("POST", "reviewSubmissions", { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: app.id } } } })).data;
  const items = (await get(`reviewSubmissions/${submission.id}/items`)).data;
  if (!items.length) {
    await call("POST", "reviewSubmissionItems", {
      type: "reviewSubmissionItems",
      relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } },
    });
  }
  const sent = await call("PATCH", `reviewSubmissions/${submission.id}`, { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } });
  console.log("review", versionString, "build", build, sent.data.attributes.state);
}
if (process.argv[2] === "submit") await submit(process.argv[3], process.argv[4]);

async function release(versionString, buildNumber) {
  const version = (await get(`apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`)).data.find(({ attributes }) => attributes.versionString === versionString);
  const state = version?.attributes.appVersionState;
  if (state !== "PENDING_DEVELOPER_RELEASE") throw new Error(`${versionString} is ${state}`);
  const build = (await get(`appStoreVersions/${version.id}/build`)).data?.attributes.version;
  if (build !== buildNumber) throw new Error(`${versionString} has build ${build}`);
  await call("POST", "appStoreVersionReleaseRequests", {
    type: "appStoreVersionReleaseRequests",
    relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } },
  });
  console.log("release", versionString, "build", build, "requested");
}
if (process.argv[2] === "release") await release(process.argv[3], process.argv[4]);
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
