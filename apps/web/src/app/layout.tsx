import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "SecureView — Monitoramento privado", description: "Acesso seguro às suas câmeras, com autorização explícita e conexão protegida.", applicationName: "SecureView" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#101827" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body>{children}</body></html>; }
