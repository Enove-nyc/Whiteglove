/**
 * A small "Beta" mark for the web /app chrome. Hidden when the native shell
 * already draws its own (data-wg-native-beta-shell=1), and hidden until that
 * attribute is set so the native app never flashes a second badge.
 */
export default function WebBetaBadge() {
  return (
    <span className="wg-web-beta-badge inline-flex items-center rounded-full bg-[#15204A] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
      Beta
    </span>
  );
}
