import React from "react";

// ── Section wrapper ───────────────────────────────────────────
function Section({ title, children }) {
    return (
        <div style={{ marginTop: 16 }}>
            <p style={{
                fontSize: 10, fontWeight: 700,
                letterSpacing: 1, color: "#6e7681",
                textTransform: "uppercase",
                marginBottom: 8
            }}>
                {title}
            </p>
            {children}
        </div>
    );
}

// ── Labelled slider ───────────────────────────────────────────
function Slider({ label, value, min, max, step, onChange }) {
    return (
        <div>
            <label style={{
                fontSize: 11, color: "#8b949e",
                display: "block", marginBottom: 2
            }}>
                {label}: {typeof value === "number" && value % 1 !== 0
                    ? value.toFixed(3) : value}
            </label>
            <input
                type="range"
                min={min} max={max} step={step}
                value={value}
                onChange={e => onChange(
                    step % 1 !== 0
                        ? parseFloat(e.target.value)
                        : parseInt(e.target.value)
                )}
                style={{
                    width: "100%",
                    accentColor: "#1f3a8c",
                    marginBottom: 12,
                    cursor: "pointer"
                }}
            />
        </div>
    );
}

// ── Icon button ───────────────────────────────────────────────
function Btn({ children, onClick, active, color, disabled, style = {} }) {
    const bg = disabled
        ? "#161b22"
        : active
            ? (color || "#1f3a8c")
            : "#21262d";

    return (
        <button
            onClick={onClick}
            disabled={disabled}
            style={{
                width: "100%",
                padding: "8px 10px",
                marginBottom: 6,
                background: bg,
                color: disabled ? "#444d56" : "#fff",
                border: "none",
                borderRadius: 6,
                fontSize: 12,
                cursor: disabled ? "not-allowed" : "pointer",
                textAlign: "left",
                transition: "background 0.15s",
                ...style
            }}
        >
            {children}
        </button>
    );
}

// ── Toggle row ────────────────────────────────────────────────
function Toggle({ label, value, onChange }) {
    return (
        <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 6
        }}>
            <span style={{ fontSize: 12, color: "#c9d1d9" }}>{label}</span>
            <button
                onClick={() => onChange(!value)}
                style={{
                    padding: "3px 10px",
                    fontSize: 11,
                    background: value ? "#1c6e3a" : "#21262d",
                    color: "#fff",
                    border: "none",
                    borderRadius: 4,
                    cursor: "pointer"
                }}
            >
                {value ? "ON" : "OFF"}
            </button>
        </div>
    );
}

// ── Legend row ────────────────────────────────────────────────
function Legend({ items }) {
    return (
        <div style={{
            padding: "6px 8px",
            background: "#0d1117",
            border: "1px solid #30363d",
            borderRadius: 4,
            marginBottom: 6
        }}>
            {items.map(({ color, label }) => (
                <div key={label} style={{
                    display: "flex", alignItems: "center",
                    gap: 6, marginBottom: 2
                }}>
                    <div style={{
                        width: 12, height: 12,
                        background: color,
                        borderRadius: 2,
                        flexShrink: 0
                    }} />
                    <span style={{ fontSize: 11, color: "#8b949e" }}>
                        {label}
                    </span>
                </div>
            ))}
        </div>
    );
}

// ── Main Controls export ──────────────────────────────────────
export { Section, Slider, Btn, Toggle, Legend };