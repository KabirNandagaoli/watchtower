import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Watchtower — AI operations, with authority";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 84px",
          background: "linear-gradient(135deg, #f8f8f5 0%, #edf1f6 100%)",
          color: "#14253d",
          fontFamily: "Arial, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 24, letterSpacing: 3 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 14,
              background: "#14253d",
              color: "white",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            W
          </div>
          WATCHTOWER
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 960 }}>
          <div style={{ color: "#5574a0", fontSize: 20, letterSpacing: 4 }}>AI AGENT CONTROL PLANE</div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 70, lineHeight: 1.12, fontWeight: 600, letterSpacing: -2 }}>
            AI operations,<br />with authority.
          </div>
          <div style={{ fontSize: 27, color: "#4d5a6c" }}>
            Permissions, human approvals and clear activity history.
          </div>
        </div>
        <div style={{ display: "flex", gap: 22, fontSize: 20, color: "#67758a" }}>
          BUILD <span>·</span> MANAGE <span>·</span> SECURE <span>·</span> EXECUTE
        </div>
      </div>
    ),
    size,
  );
}
