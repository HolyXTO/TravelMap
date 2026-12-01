import React from "react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("[TravelMap ErrorBoundary]", error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || "页面渲染遇到意外错误";
    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          background: "#f8fafc",
          color: "#0f172a",
          fontFamily: '"Microsoft YaHei", system-ui, -apple-system, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: "460px",
            width: "100%",
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "16px",
            padding: "28px 24px",
            boxShadow: "0 12px 32px rgba(15, 23, 42, 0.08)",
            textAlign: "center",
          }}
        >
          <h2 style={{ margin: "0 0 10px", fontSize: "1.2rem", color: "#0f172a" }}>
            页面加载遇到一点小问题
          </h2>
          <p
            style={{
              margin: "0 0 20px",
              fontSize: "0.9rem",
              color: "#64748b",
              lineHeight: 1.6,
              wordBreak: "break-word",
            }}
          >
            {message}
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "9px 18px",
                borderRadius: "10px",
                border: "none",
                background: "#123c30",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              刷新页面
            </button>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, error: null })}
              style={{
                padding: "9px 18px",
                borderRadius: "10px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              尝试继续
            </button>
          </div>
        </div>
      </div>
    );
  }
}
