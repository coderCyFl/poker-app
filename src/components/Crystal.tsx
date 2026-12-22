import { useState, type CSSProperties } from "react";
import type { Words } from "@/lib/i18n";
import { formatChips } from "@/lib/game";
import { base, Icon } from "./Artwork";
import { t } from "./ThemeProvider";

export const crystalArt = {
  "--coin": "url(" + base + "/crystal/small.svg)",
  "--micro": "url(" + base + "/crystal/micro.svg)",
} as CSSProperties;

export function WalletButton({
  w,
  open,
  balance,
}: {
  w: Words;
  open: () => void;
  balance?: number;
}) {
  return (
    <button
      type="button"
      onClick={open}
      className="wallet-nav"
      aria-label={t(w, "Wallet", "錢包")}
    >
      <Icon name="wallet" />
      {balance === undefined ? t(w, "Wallet", "錢包") : formatChips(balance)}
    </button>
  );
}

export function CrystalFace({ w, balance }: { w: Words; balance?: number }) {
  const [reverse, flip] = useState(false);
  return (
    <div className="cashier">
      <span>
        {balance === undefined
          ? t(w, "Play coins", "遊戲幣")
          : t(w, "Available balance", "可用餘額")}
      </span>
      <button
        type="button"
        className="wallet-coin"
        aria-label={
          reverse
            ? t(w, "Show front", "顯示正面")
            : t(w, "Show reverse", "顯示背面")
        }
        aria-pressed={reverse}
        onClick={() => flip(!reverse)}
        style={{
          backgroundImage:
            "url(" +
            base +
            "/crystal/" +
            (reverse ? "reverse" : "wallet") +
            ".webp)",
        }}
      />
      <strong>
        {balance === undefined ? "P.K Crystal" : formatChips(balance)}
      </strong>
      {balance !== undefined && <small>{t(w, "Crystals", "水晶")}</small>}
    </div>
  );
}

export function CrystalActions({
  w,
  refill,
  send,
  receive,
  disabled,
}: {
  w: Words;
  refill?: () => void;
  send?: () => void;
  receive?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="wallet-actions">
      <button
        type="button"
        className="primary"
        disabled={!refill || disabled}
        onClick={refill}
      >
        <Icon name="plus" />
        {t(w, "Get free coins", "領取遊戲幣")}
      </button>
      <button type="button" disabled={!send || disabled} onClick={send}>
        <Icon name="arrow" />
        {t(w, "Send", "轉送")}
      </button>
      <button type="button" disabled={!receive || disabled} onClick={receive}>
        <Icon name="grid" />
        {t(w, "Receive", "接收")}
      </button>
    </div>
  );
}

export function PlayOnly({ w }: { w: Words }) {
  return (
    <p className="wallet-footnote">
      {t(w, "Play coins only · No cash value", "只供遊戲使用 · 無現金價值")}
    </p>
  );
}

export function WalletUnavailable({ w }: { w: Words }) {
  return (
    <>
      <CrystalFace w={w} />
      <div className="wallet-info">
        <strong>
          <Icon name="lock" size={16} />
          {t(w, "Practice only", "練習模式")}
        </strong>
        <p>
          {t(
            w,
            "This version has no wallet service configured. Play with practice chips or open a wallet-enabled version to send free Crystals.",
            "此版本未設定錢包服務。你可使用練習籌碼，或開啟已啟用錢包的版本來轉送免費水晶。",
          )}
        </p>
      </div>

      <PlayOnly w={w} />
    </>
  );
}
