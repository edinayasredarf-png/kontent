import {
  Instagram,
  Facebook,
  Youtube,
  Linkedin,
  Send,
  Music2,
  MessageCircle,
} from "lucide-react";
const colors: Record<string, string> = {
  vk: "#0077ff",
  telegram: "#26a5df",
  telegram_stories: "#0099d6",
  max: "#5141f4",
  facebook: "#4267b2",
  instagram: "#ed327c",
  pinterest: "#cb2028",
  ok: "#f58200",
  youtube: "#ff0033",
  tiktok: "#080808",
  discord: "#5865f2",
  linkedin: "#0077b5",
  threads: "#111",
  x: "#111",
  viber: "#7360f2",
  tenchat: "#ff3038",
  avito: "#f0f3f6",
};
export function PostingSocialIcon({
  kind,
  size = 36,
}: {
  kind: string;
  size?: number;
}) {
  const Icon = (
    {
      instagram: Instagram,
      facebook: Facebook,
      youtube: Youtube,
      linkedin: Linkedin,
      telegram: Send,
      telegram_stories: Send,
      tiktok: Music2,
      max: MessageCircle,
    } as Record<string, typeof Instagram>
  )[kind];
  return (
    <span
      aria-hidden="true"
      className={`posting-social posting-social-${kind}`}
      style={{
        width: size,
        height: size,
        background: colors[kind] || "#64748b",
      }}
    >
      {Icon ? (
        <Icon
          size={size * 0.62}
          fill={
            ["telegram", "facebook", "youtube"].includes(kind)
              ? "currentColor"
              : "none"
          }
          strokeWidth={2}
        />
      ) : (
        <span style={{ fontSize: size * 0.49 }}>
          {(
            {
              vk: "ᴠκ",
              pinterest: "P",
              ok: "я",
              discord: "☷",
              threads: "@",
              x: "𝕏",
              viber: "☎",
              tenchat: "T",
              avito: "●",
            } as Record<string, string>
          )[kind] || kind.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}
