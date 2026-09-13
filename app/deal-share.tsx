"use client";

import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { dealShareUrl } from "../lib/deal-links";

export default function DealShare({ id, title }: { id: string; title: string }) {
  const [message, setMessage] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  async function copyLink() {
    const url = dealShareUrl(location.origin, id);
    try { await navigator.clipboard.writeText(url); setMessage("Deal link copied."); setManualUrl(""); }
    catch { setManualUrl(url); setMessage("Select and copy this deal link."); }
  }
  async function share() {
    if (!navigator.share) { await copyLink(); return; }
    try { await navigator.share({ title, url: dealShareUrl(location.origin, id) }); setMessage(""); }
    catch (error) { if (!(error instanceof Error && error.name === "AbortError")) await copyLink(); }
  }
  return <div className="deal-share"><div><button onClick={share}><Share2 size={16}/>Share deal</button><button onClick={copyLink}><Copy size={16}/>Copy link</button></div><span role="status">{message}</span>{manualUrl && <input aria-label="Deal link" readOnly value={manualUrl} onFocus={event => event.target.select()}/>}</div>;
}
