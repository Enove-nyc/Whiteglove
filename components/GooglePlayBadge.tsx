import Image from "next/image";

/**
 * Official "Get it on Google Play" badge. The PNG is Google's en_badge_web_generic
 * asset, saved locally from https://play.google.com/intl/en_us/badges/ so the
 * page does not need a CSP exception for play.google.com images. Do not recolor,
 * crop, or restyle the artwork; only scale it proportionally.
 */
export default function GooglePlayBadge({
  href,
  className = "",
}: {
  href: string;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center ${className}`.trim()}
    >
      <Image
        src="/badges/get-it-on-google-play.png"
        alt="Get it on Google Play"
        width={646}
        height={250}
        className="h-[60px] w-auto"
      />
    </a>
  );
}
