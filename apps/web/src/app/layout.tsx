import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./polish.css";
export const metadata: Metadata = { title: "SecureView — Monitoramento privado", description: "Acesso seguro às suas câmeras, com autorização explícita e conexão protegida.", applicationName: "SecureView" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#080f1b" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body><div className="site-content">{children}</div><footer className="site-credit">SecureView <span>by: davi</span></footer></body></html>; }
