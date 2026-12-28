import { ImageResponse } from "next/og";

export const alt = "EthioPost commission dashboard";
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
          justifyContent: "center",
          padding: 90,
          background: "#0b3d2e",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", fontSize: 82 }}>EthioPost</div>
        <div style={{ display: "flex", fontSize: 42, marginTop: 24 }}>
          DFS commissions by agent, branch and district
        </div>
      </div>
    ),
    size,
  );
}
