import { ANDROID_PLATFORM_SCRIPT } from "@/lib/android-app";

/** Same inline script on every page; it only sets data attributes from the browser's user agent. */
export default function AndroidPlatformScript() {
  return <script dangerouslySetInnerHTML={{ __html: ANDROID_PLATFORM_SCRIPT }} />;
}
