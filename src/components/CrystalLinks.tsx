import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { Words } from "@/lib/i18n";
import { crystalLink, readCrystalLink, type CrystalLink } from "@/lib/crystal";
import { base } from "./Artwork";
import { t } from "./ThemeProvider";

export function CopyID({ id, w }: { id: string; w: Words }) {
  const [result, setResult] = useState("");
  return (
    <button
      className="cr-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          setResult(w.copied);
        } catch {
          setResult(w.copyError);
        }
      }}
    >
      {result || t(w, "Copy ID", "複製編號")} · <b>#{id}</b>
    </button>
  );
}
export function ShareCrystal({ w, target }: { w: Words; target: CrystalLink }) {
  const link = crystalLink(target, location.origin, base);
  const [result, setResult] = useState("");
  const text =
    target.kind === "player"
      ? t(
          w,
          `Send me free P.K Crystals using my player ID #${target.id}.`,
          `用我的玩家編號 #${target.id} 轉送免費 P.K 水晶給我。`,
        )
      : t(
          w,
          `Join my P.K Crystal table ${target.id} · 5,000 Crystals`,
          `加入我的 P.K 水晶牌桌 ${target.id} · 5,000 水晶`,
        );
  return (
    <>
      <QRCodeSVG
        className="room-qr"
        title={text}
        value={link}
        size={200}
        marginSize={4}
        level="M"
      />
      <input
        readOnly
        aria-label={t(w, "Public link", "公開連結")}
        value={link}
        onFocus={(e) => e.target.select()}
      />
      <button
        className="primary"
        onClick={async () => {
          if (navigator.share) {
            try {
              await navigator.share({ title: "P.K", text, url: link });
              return;
            } catch (e) {
              if (e instanceof Error && e.name === "AbortError") return;
            }
          }
          try {
            await navigator.clipboard.writeText(link);
            setResult(w.copied);
          } catch {
            setResult(w.copyError);
          }
        }}
      >
        {result || t(w, "Share link", "分享連結")}
      </button>
    </>
  );
}

// Only mounted after the player explicitly requests a scan.
export function CrystalScanner({
  w,
  done,
}: {
  w: Words;
  done: (id?: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, fail] = useState("");
  const onResult = useRef(done);
  useEffect(() => {
    onResult.current = done;
  }, [done]);
  useEffect(() => {
    let stopped = false,
      stream: MediaStream | undefined,
      timer: number;
    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    async function start() {
      const el = video.current!;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (stopped) return stop();
      el.srcObject = stream;
      await el.play();
      const { default: decode } = await import("jsqr");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      function scan() {
        if (stopped) return;
        if (el.videoWidth && el.readyState >= 2) {
          const ratio = Math.min(
            1,
            720 / Math.max(el.videoWidth, el.videoHeight),
          );
          const width = (canvas.width = Math.round(el.videoWidth * ratio));
          const height = (canvas.height = Math.round(el.videoHeight * ratio));
          ctx.drawImage(el, 0, 0, width, height);
          const code = decode(
            ctx.getImageData(0, 0, width, height).data,
            width,
            height,
          );
          if (code) {
            stop();
            const target = readCrystalLink(code.data, location.origin, base);
            if (target?.kind === "player") onResult.current(target.id);
            else
              fail(
                t(
                  w,
                  "Use a P.K Receive QR, or paste the player ID below.",
                  "請使用 P.K 收款碼，或在下方貼上玩家編號。",
                ),
              );
            return;
          }
        }
        timer = window.setTimeout(scan, 220);
      }
      scan();
    }
    void start().catch(() => {
      if (!stopped)
        fail(
          t(
            w,
            "Camera unavailable. Ask your friend to copy their ID or link and paste it below.",
            "無法使用相機。請朋友複製玩家編號或連結，再貼在下方。",
          ),
        );
      stop();
    });
    return stop;
  }, [w]);
  return (
    <>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <video ref={video} muted playsInline className="cr-scan" />
      )}
      <button onClick={() => done()}>
        {t(w, "Close scanner", "關閉掃描器")}
      </button>
    </>
  );
}
