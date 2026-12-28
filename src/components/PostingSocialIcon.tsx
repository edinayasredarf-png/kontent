import { MessageCircle } from "lucide-react";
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
  avito: "#f0f3f6",
};
export function PostingSocialIcon({
  kind,
  size = 36,
}: {
  kind: string;
  size?: number;
}) {
  const asset =
    (
      { ok: "odnoklassniki", telegram_stories: "telegram" } as Record<
        string,
        string
      >
    )[kind] || kind;
  const known = [
    "vk",
    "telegram",
    "max",
    "facebook",
    "instagram",
    "pinterest",
    "odnoklassniki",
    "youtube",
    "tiktok",
    "discord",
    "linkedin",
    "threads",
    "x",
    "viber",
    "avito",
  ];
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
      {known.includes(asset) ? (
        <img
          src={
            asset === "max"
              ? "/posting-icons/max.png"
              : asset === "avito"
                ? "/posting-icons/avito.ico"
                : `/posting-icons/${["vk", "telegram"].includes(asset) ? asset + "-color" : asset}.svg`
          }
          alt=""
          width={size}
          height={size}
        />
      ) : (
        <MessageCircle size={size * 0.62} />
      )}
    </span>
  );
}
