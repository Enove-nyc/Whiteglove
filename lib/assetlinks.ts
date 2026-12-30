/**
 * Digital Asset Links served directly on the Worker light path (no Next load, no redirect).
 * Keeps public/.well-known/assetlinks.json and the light-path response in exact sync.
 *
 * Play App Signing fingerprint for com.whitegloveitineraries.family confirmed by Maneger
 * (from Play Console > App integrity, also recorded in /workspace/wgi-notes/push/android-public-beta.md).
 */
export const ASSETLINKS_PATH = "/.well-known/assetlinks.json";

export const ANDROID_FAMILY_PACKAGE = "com.whitegloveitineraries.family";

/** Confirmed Play App Signing key (deployment certificate) SHA-256. */
export const ANDROID_FAMILY_APP_SIGNING_SHA256 =
  "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40";

/** Confirmed Play Upload key SHA-256 (verified against /workspace/wgi-notes/push/android-public-beta.md). */
export const ANDROID_FAMILY_UPLOAD_SHA256 =
  "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A";

export const ANDROID_FAMILY_FINGERPRINTS = [
  ANDROID_FAMILY_APP_SIGNING_SHA256,
  ANDROID_FAMILY_UPLOAD_SHA256,
] as const;

export const ASSETLINKS_STATEMENTS = [
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.whitegloveitineraries.family",
      "sha256_cert_fingerprints": [
        "1B:42:78:E9:FD:A6:AB:48:CA:D7:31:E8:D2:5B:BF:7B:D2:57:A8:56:55:EC:4C:52:3F:C9:F7:F1:B7:01:72:40",
        "3A:F9:8D:E9:A3:DA:39:F9:FF:3A:34:F1:DE:BF:00:B3:30:AD:2E:DC:19:E6:50:03:FF:70:12:C8:ED:8F:68:0A"
      ]
    }
  },
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.whitegloveitineraries.app",
      "sha256_cert_fingerprints": [
        "84:76:C9:E4:B5:54:8A:86:DC:FB:C6:A9:DD:6F:15:E4:82:85:0D:F8:AF:A8:89:DF:30:1F:90:82:CF:70:50:2E",
        "72:C9:3A:DD:F4:FB:E7:E4:70:AC:7E:C7:BD:7A:09:49:8A:FB:F9:86:97:DC:46:B5:B3:3E:40:27:DC:91:7A:72"
      ]
    }
  },
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.Whiteglovekoshertravel.app",
      "sha256_cert_fingerprints": [
        "58:B4:7C:C1:80:4F:7F:1A:A6:9C:53:D6:C5:BE:4C:CE:9A:DF:D7:53:8B:F4:B5:67:FA:47:D4:19:B1:71:D8:2C"
      ]
    }
  },
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.whiteglovekoshertravel.app",
      "sha256_cert_fingerprints": [
        "58:B4:7C:C1:80:4F:7F:1A:A6:9C:53:D6:C5:BE:4C:CE:9A:DF:D7:53:8B:F4:B5:67:FA:47:D4:19:B1:71:D8:2C"
      ]
    }
  },
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.whitegloveadmin.app",
      "sha256_cert_fingerprints": [
        "D3:6C:64:14:98:C9:FA:BB:D7:34:E4:05:1B:6F:59:B5:3F:00:D8:F0:68:14:38:69:74:37:B1:F2:98:8E:57:A8",
        "10:C1:57:79:15:A3:A1:C8:F2:FC:F4:E3:39:F1:E0:EE:37:80:C2:AA:5A:DD:35:05:C2:9C:A1:C2:D6:12:4C:1D"
      ]
    }
  }
] as const;

const ASSETLINKS_BODY = JSON.stringify(ASSETLINKS_STATEMENTS, null, 2) + "\n";

export function serveAssetLinks(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return null;
  }
  if (pathname !== ASSETLINKS_PATH) return null;
  return new Response(request.method === "HEAD" ? null : ASSETLINKS_BODY, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
