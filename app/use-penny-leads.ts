"use client";

import {useEffect, useState} from 'react';
import type {PennyLead} from '../lib/penny-leads';
import type {PennyLeadSourceState} from '../lib/penny-lead-sources';

export type PennyLeadFeed = {leads: PennyLead[]; sources: PennyLeadSourceState[]; asOf: string; nextPollMs: number; store: string | null};
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 3000;
const date = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
function link(value: unknown) {
  if (!text(value)) return false;
  try {const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password;} catch {return false;}
}
export function parsePennyLeads(value: unknown, store: string | null): PennyLeadFeed {
  const invalid = () => {throw new Error('Penny lead response could not be read.');};
  if (!object(value) || value.store !== store || !date(value.asOf) || !Number.isSafeInteger(value.nextPollMs) || Number(value.nextPollMs) < 1000 || Number(value.nextPollMs) > 300000 || !Array.isArray(value.leads) || value.leads.length > 500 || !Array.isArray(value.sources) || value.sources.length > 20) return invalid();
  const ids = new Set<string>();
  for (const row of value.leads) {
    if (!object(row) || !text(row.id) || ids.has(row.id) || !['community-lead', 'publisher-lead'].includes(String(row.kind)) || row.priceCents !== 1 || row.currency !== 'USD' || row.availability !== 'unknown' || !text(row.title) || !text(row.retailerId) || store !== null && row.retailerId !== store || !text(row.retailerName) || !text(row.sourceName) || !text(row.sourceId) || !link(row.sourceUrl) || row.productUrl !== null && !link(row.productUrl) || !text(row.productId) || !['sku', 'upc'].includes(String(row.productIdType)) || !object(row.reportedAt) || !date(row.reportedAt.value) || !['day', 'instant'].includes(String(row.reportedAt.precision)) || !date(row.firstSeenAt) || !date(row.lastSeenAt) || !Array.isArray(row.states) || row.states.some(state => typeof state !== 'string' || !/^[A-Z]{2}$/.test(state)) || !Array.isArray(row.priceTerms) || row.priceTerms.some(term => !text(term))) return invalid();
    if (row.reportedAt.precision === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(row.reportedAt.value)) return invalid();
    if (Date.parse(row.reportedAt.value) > Date.parse(value.asOf) || Date.parse(row.lastSeenAt) > Date.parse(value.asOf) || Date.parse(row.firstSeenAt) > Date.parse(row.lastSeenAt)) return invalid();
    if (row.reportCount !== undefined && (!Number.isSafeInteger(row.reportCount) || Number(row.reportCount) < 0)) return invalid();
    ids.add(row.id);
  }
  for (const source of value.sources) if (!object(source) || !text(source.id) || !['ok', 'error'].includes(String(source.status)) || !date(source.checkedAt) || source.lastSuccessAt !== null && !date(source.lastSuccessAt) || typeof source.message !== 'string') return invalid();
  return value as unknown as PennyLeadFeed;
}

type LeadState = {key: string; data: PennyLeadFeed | null; loading: boolean; error: string; now: number};
export function usePennyLeads(retailerId: string) {
  const supported = ['homedepot', 'dollargeneral', 'all'].includes(retailerId);
  const store = retailerId === 'all' ? null : retailerId;
  const [state, setState] = useState<LeadState>(() => ({key: retailerId, data: null, loading: supported, error: '', now: Date.now()}));
  useEffect(() => {
    if (!supported) return;
    let active = true, timer: ReturnType<typeof setTimeout> | undefined, controller: AbortController | undefined;
    let etag = '', cached: PennyLeadFeed | null = null, failures = 0;
    setState({key: retailerId, data: null, loading: true, error: '', now: Date.now()});
    async function poll() {
      let delay = 5000;
      controller = new AbortController();
      const requestController = controller;
      const timeout = setTimeout(() => requestController.abort(), 12000);
      try {
        if (!navigator.onLine) throw new Error('Offline. Lead checks resume automatically.');
        const response = await fetch(`/api/penny-leads${store ? `?store=${encodeURIComponent(store)}` : ''}`, {cache: 'no-store', signal: requestController.signal, headers: etag ? {'If-None-Match': etag} : undefined});
        if (!response.ok && response.status !== 304) {
          const retry = response.headers.get('Retry-After');
          const requested = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : 0;
          if (Number.isFinite(requested)) delay = Math.max(delay, Math.min(requested, 300000));
          throw new Error('Lead source temporarily unavailable. Retrying automatically.');
        }
        if (response.status === 304) {if (!cached) throw new Error('Lead snapshot unavailable.');}
        else {
          if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('Lead response was not JSON.');
          const body = await response.text();
          if (body.length > 2 * 1024 * 1024) throw new Error('Lead response exceeded its size limit.');
          cached = parsePennyLeads(JSON.parse(body), store);
          etag = response.headers.get('ETag') || '';
        }
        requestController.signal.throwIfAborted();
        failures = 0;
        delay = Math.max(5000, cached?.nextPollMs || 5000);
        if (active) setState({key: retailerId, data: cached, loading: false, error: '', now: Date.now()});
      } catch (error) {
        delay = Math.max(delay, Math.min(60000, 5000 * 2 ** Math.min(failures++, 4)));
        if (active) setState(previous => ({...previous, loading: false, error: error instanceof Error && error.name !== 'AbortError' ? error.message : 'Lead check timed out. Retrying automatically.', now: Date.now()}));
      } finally {
        clearTimeout(timeout);
        if (active) timer = setTimeout(() => void poll(), delay);
      }
    }
    void poll();
    return () => {active = false; if (timer) clearTimeout(timer); controller?.abort();};
  }, [retailerId, store, supported]);
  return state.key === retailerId ? state : {key: retailerId, data: null, loading: supported, error: '', now: state.now};
}
