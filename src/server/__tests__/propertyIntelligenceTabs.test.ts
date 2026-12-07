/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { getFullMarketplaceFallbackProperties } from '../../utils/storage.ts';
import type { Property } from '../../types/property.ts';

// Minimal DOM shim sufficient for React 19 createRoot interactive tab & select testing
class ShimNode {
  nodeType: number;
  nodeName: string;
  parentNode: ShimNode | null = null;
  childNodes: ShimNode[] = [];
  ownerDocument: ShimDocument;

  constructor(nodeType: number, nodeName: string, ownerDocument: ShimDocument) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
  }

  get firstChild(): ShimNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): ShimNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): ShimNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
      ? this.parentNode.childNodes[idx + 1]
      : null;
  }

  get previousSibling(): ShimNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
  }

  appendChild(child: ShimNode): ShimNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(newNode: ShimNode, refNode: ShimNode | null): ShimNode {
    if (!refNode) return this.appendChild(newNode);
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    const idx = this.childNodes.indexOf(refNode);
    newNode.parentNode = this;
    if (idx === -1) {
      this.childNodes.push(newNode);
    } else {
      this.childNodes.splice(idx, 0, newNode);
    }
    return newNode;
  }

  removeChild(child: ShimNode): ShimNode {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    this.childNodes = [];
    if (val) {
      this.appendChild(new ShimText(String(val), this.ownerDocument));
    }
  }
}

class ShimText extends ShimNode {
  data: string;
  constructor(data: string, doc: ShimDocument) {
    super(3, '#text', doc);
    this.data = data;
  }
  get nodeValue(): string {
    return this.data;
  }
  set nodeValue(v: string) {
    this.data = String(v);
  }
  get textContent(): string {
    return this.data;
  }
  set textContent(v: string) {
    this.data = String(v);
  }
}

class ShimElement extends ShimNode {
  tagName: string;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  listeners = new Map<string, Set<(ev: any) => void>>();
  private _value = '';
  checked = false;
  disabled = false;
  selected = false;
  multiple = false;

  constructor(tagName: string, doc: ShimDocument) {
    super(1, tagName.toUpperCase(), doc);
    this.tagName = tagName.toUpperCase();
  }

  get id(): string {
    return this.attrs.get('id') || '';
  }
  set id(v: string) {
    this.attrs.set('id', String(v));
  }

  get className(): string {
    return this.attrs.get('class') || '';
  }
  set className(v: string) {
    this.attrs.set('class', String(v));
  }

  get value(): string {
    return this._value;
  }
  set value(v: string) {
    this._value = String(v ?? '');
  }

  get options(): ShimElement[] {
    return this.querySelectorAll('option');
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  addEventListener(type: string, fn: (ev: any) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (ev: any) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: any): boolean {
    const event =
      typeof ev === 'object' && ev !== null
        ? ev
        : { type: String(ev), bubbles: true };
    event.target = event.target || this;
    event.defaultPrevented = false;
    event.preventDefault = () => {
      event.defaultPrevented = true;
    };
    let stopped = false;
    event.stopPropagation = () => {
      stopped = true;
    };

    let current: ShimNode | null = this;
    while (current && !stopped) {
      if (current instanceof ShimElement) {
        event.currentTarget = current;
        const set = current.listeners.get(event.type);
        if (set) {
          for (const fn of Array.from(set)) {
            fn(event);
          }
        }
      }
      if (!event.bubbles) break;
      current = current.parentNode;
    }
    return !event.defaultPrevented;
  }

  querySelectorAll(selector: string): ShimElement[] {
    const out: ShimElement[] = [];
    const walk = (node: ShimNode) => {
      for (const child of node.childNodes) {
        if (child instanceof ShimElement) {
          if (matchesSimpleSelector(child, selector)) {
            out.push(child);
          }
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): ShimElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSimpleSelector(el: ShimElement, selector: string): boolean {
  if (selector.startsWith('#')) {
    return el.id === selector.slice(1);
  }
  const attrMatch = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/);
  if (attrMatch) {
    return el.getAttribute(attrMatch[1]) === attrMatch[2];
  }
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

class ShimDocument extends ShimNode {
  defaultView: any = null;
  body: ShimElement;
  documentElement: ShimElement;
  activeElement: ShimElement | null = null;
  listeners = new Map<string, Set<(ev: any) => void>>();

  constructor() {
    super(9, '#document', null as any);
    this.ownerDocument = this;
    this.documentElement = new ShimElement('html', this);
    this.body = new ShimElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  createElement(tag: string): ShimElement {
    return new ShimElement(tag, this);
  }
  createElementNS(_ns: string, tag: string): ShimElement {
    return new ShimElement(tag, this);
  }
  createTextNode(text: string): ShimText {
    return new ShimText(text, this);
  }
  createComment(_text: string): ShimNode {
    return new ShimNode(8, '#comment', this);
  }
  addEventListener(type: string, fn: (ev: any) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (ev: any) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  getElementById(id: string): ShimElement | null {
    return this.body.querySelector(`#${id}`);
  }
  querySelector(selector: string): ShimElement | null {
    return this.body.querySelector(selector);
  }
  querySelectorAll(selector: string): ShimElement[] {
    return this.body.querySelectorAll(selector);
  }
}

const prevWindow = (globalThis as any).window;
const prevDocument = (globalThis as any).document;
const prevFetch = globalThis.fetch;
const prevIsReactActEnv = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

before(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('/api/ml/model-info')) {
      return {
        ok: true,
        json: async () => ({
          datasetMetadata: {
            totalCleanedRows: 879,
            dateRange: { earliest: '2022-04-27', latest: '2022-07-09' },
          },
          evaluationMetrics: {
            primary: { r2Score: 0.78, maeInr: 4500, rmseInr: 6200, medianAeInr: 3800 },
            testResidualCoverage: { treeIntervalEmpiricalCoveragePercent: 71.5 },
          },
          featureImportances: [],
          disclaimer: 'Test 2022 RF model disclaimer.',
        }),
      } as any;
    }
    if (url.includes('/api/market/current')) {
      return {
        ok: true,
        json: async () => ({
          latestBenchmarks: [],
        }),
      } as any;
    }
    if (url.includes('/api/ml/predict-rent')) {
      return {
        ok: true,
        json: async () => ({
          predictedRent: 29500,
          predictionInterval: { low: 25000, high: 34000, method: 'RF spread' },
          actualRent: 28000,
          differenceAmount: -1500,
          differencePercent: -5.1,
          valuationStatus: 'near_estimate',
          valuationLabel: 'Near 2022 ML Estimate',
          domainApplicability: 'direct_residential',
          domainNote: 'Direct residential match',
          localityMatchedInTraining: true,
          localityMatchLabel: 'Koramangala',
          usedDefaultsForMissing: [],
          topFeatureContributions: [],
          modelName: 'Random Forest Regressor',
          modelMetrics: {
            modelId: 'random_forest',
            modelName: 'Random Forest Regressor',
            maeInr: 4500,
            rmseInr: 6200,
            r2Score: 0.78,
            logRmse: 0.25,
            logR2Score: 0.8,
            medianAeInr: 3800,
            isPrimaryProduction: true,
          },
          modelComparison: [],
          globalFeatureImportances: [],
          datasetInfo: {
            totalRecords: 879,
            trainCount: 703,
            testCount: 176,
            dateRange: { earliest: '2022-04-27', latest: '2022-07-09' },
          },
          currentMarketBenchmark: null,
          disclaimer: '2022 historical model estimate.',
        }),
      } as any;
    }
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as typeof fetch;
});

after(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = prevIsReactActEnv;
  globalThis.fetch = prevFetch;
  if (prevWindow === undefined) delete (globalThis as any).window;
  else (globalThis as any).window = prevWindow;
  if (prevDocument === undefined) delete (globalThis as any).document;
  else (globalThis as any).document = prevDocument;
});

test('Decision & Financial Intelligence Workbench renders distinct tab content interactively across all 4 tabs and 5 property types', async (t) => {
  const fullCatalog = getFullMarketplaceFallbackProperties();

  const pgRent = fullCatalog.find((p) => p.category === 'Student PG')!;
  const resRent = fullCatalog.find(
    (p) => p.category === 'Residential' && p.specs?.transactionType !== 'Buy'
  )!;
  const resBuy = fullCatalog.find(
    (p) =>
      p.category === 'Residential' &&
      p.specs?.transactionType === 'Buy' &&
      p.specs?.marketplaceCategory !== 'Plots & Land'
  )!;
  const commercial = fullCatalog.find((p) => p.category === 'Commercial')!;
  const plot = fullCatalog.find((p) => p.specs?.marketplaceCategory === 'Plots & Land')!;

  assert.ok(pgRent && resRent && resBuy && commercial && plot);

  const { PropertyIntelligencePage } = await import('../../pages/PropertyIntelligencePage.tsx');
  const { createRoot } = await import('react-dom/client');

  await t.test('1. Clicking each of the 4 tabs dynamically swaps visible tabpanel content using activeTab state', async () => {
    const doc = new ShimDocument();
    const win: any = {
      document: doc,
      Element: ShimElement,
      HTMLElement: ShimElement,
      HTMLInputElement: ShimElement,
      HTMLSelectElement: ShimElement,
      HTMLTextAreaElement: ShimElement,
      HTMLButtonElement: ShimElement,
      HTMLAnchorElement: ShimElement,
      HTMLIFrameElement: class HTMLIFrameElement {},
      Node: ShimNode,
      Text: ShimText,
      navigator: { userAgent: 'node-test' },
      location: { href: 'http://localhost:3000/' },
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
      cancelAnimationFrame: (id: any) => clearTimeout(id),
    };
    doc.defaultView = win;
    (globalThis as any).window = win;
    (globalThis as any).document = doc;

    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const root = createRoot(container as any);

    await act(async () => {
      root.render(
        React.createElement(PropertyIntelligencePage, {
          properties: fullCatalog,
          selectedProperty: resBuy,
          onSelectProperty: () => {},
        })
      );
    });

    // Initial tab for Buy property is 'buyer'
    const buyerPanel = container.querySelector('#workbench-panel-buyer');
    assert.ok(buyerPanel, 'Expected buyer tabpanel to render initially for Buy property');
    assert.equal(container.querySelector('#workbench-panel-renter'), null);
    assert.equal(container.querySelector('#workbench-panel-investor'), null);
    assert.equal(container.querySelector('#workbench-panel-provider'), null);
    assert.match(buyerPanel.textContent, /Buyer Acquisition & Home Loan Inputs/);
    assert.match(buyerPanel.textContent, /Karnataka Stamp Duty/);
    assert.match(buyerPanel.textContent, /Registration Fee/);
    assert.match(buyerPanel.textContent, /Total Acquisition Cost/);

    // Click Renter Intelligence tab
    const renterTabBtn = container.querySelector('#workbench-tab-renter')!;
    await act(async () => {
      renterTabBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    const renterPanel = container.querySelector('#workbench-panel-renter');
    assert.ok(renterPanel, 'Expected renter tabpanel after clicking Renter Intelligence');
    assert.equal(container.querySelector('#workbench-panel-buyer'), null);
    assert.equal(renterTabBtn.getAttribute('aria-selected'), 'true');
    assert.match(renterPanel.textContent, /Renter Affordability, Deposit & Lease Context/);
    assert.match(renterPanel.textContent, /Rental Affordability \(30% Rule\)/);
    assert.match(renterPanel.textContent, /Relevant Bengaluru Rental Comparisons/);

    // Click Investor ROI & Cash Flow tab
    const investorTabBtn = container.querySelector('#workbench-tab-investor')!;
    await act(async () => {
      investorTabBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    const investorPanel = container.querySelector('#workbench-panel-investor');
    assert.ok(investorPanel, 'Expected investor tabpanel after clicking Investor ROI & Cash Flow');
    assert.equal(container.querySelector('#workbench-panel-renter'), null);
    assert.equal(investorTabBtn.getAttribute('aria-selected'), 'true');
    assert.match(investorPanel.textContent, /Rental Income, Yields & 5-Year Illustrative Cash Flow/);
    assert.match(investorPanel.textContent, /Annual Rental Income/);
    assert.match(investorPanel.textContent, /Operating Expenses & NOI/);
    assert.match(investorPanel.textContent, /5-Yr Cumulative Cash Flow/);

    // Click Seller / Provider Guide tab
    const providerTabBtn = container.querySelector('#workbench-tab-provider')!;
    await act(async () => {
      providerTabBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    const providerPanel = container.querySelector('#workbench-panel-provider');
    assert.ok(providerPanel, 'Expected provider tabpanel after clicking Seller \/ Provider Guide');
    assert.equal(container.querySelector('#workbench-panel-investor'), null);
    assert.equal(providerTabBtn.getAttribute('aria-selected'), 'true');
    assert.match(providerPanel.textContent, /Selected Listing Verification & Completeness Audit/);
    assert.match(providerPanel.textContent, /Bengaluru Micro-Market Pricing Benchmarks/);
    assert.match(providerPanel.textContent, /Provider Verification Workflow & Readiness Guide/);

    // Ensure changing Reference Property updates active tab content while preserving active tab
    const selectEl = container.querySelector('#workbench-reference-property')!;
    await act(async () => {
      selectEl.value = plot.id;
      selectEl.dispatchEvent({ type: 'change', bubbles: true });
    });
    const updatedProviderPanel = container.querySelector('#workbench-panel-provider');
    assert.ok(updatedProviderPanel, 'Expected provider tab to remain active when Reference Property changes');
    assert.ok(updatedProviderPanel.textContent.includes(plot.name));

    // Switch back to Renter Intelligence with Plot selected -> verify Plot boundary (no ₹1/mo rent)
    await act(async () => {
      container.querySelector('#workbench-tab-renter')!.dispatchEvent({ type: 'click', bubbles: true });
    });
    const plotRenterPanel = container.querySelector('#workbench-panel-renter')!;
    assert.match(plotRenterPanel.textContent, /Plots & Land do not carry monthly rental or security deposit terms/);
    assert.equal(plotRenterPanel.textContent.includes('₹1/sq.ft'), false);

    // Switch to Student PG Rent and verify Deposit Multiplier interactive button updates Renter panel
    await act(async () => {
      selectEl.value = pgRent.id;
      selectEl.dispatchEvent({ type: 'change', bubbles: true });
    });
    const pgRenterPanel = container.querySelector('#workbench-panel-renter')!;
    assert.ok(pgRenterPanel.textContent.includes(pgRent.name));
    assert.match(pgRenterPanel.textContent, /Random Forest Rent Model Not Applicable to PG & Co-Living/);
    const fiveXBtn = pgRenterPanel
      .querySelectorAll('button')
      .find((b) => b.textContent === '5×');
    assert.ok(fiveXBtn, 'Expected 5× Deposit Multiplier button inside Renter Intelligence');
    await act(async () => {
      fiveXBtn!.dispatchEvent({ type: 'click', bubbles: true });
    });
    assert.match(container.querySelector('#workbench-panel-renter')!.textContent, /5× monthly rent/);

    // Switch to Residential Rental and verify ML Residential Rental Benchmark renders
    await act(async () => {
      selectEl.value = resRent.id;
      selectEl.dispatchEvent({ type: 'change', bubbles: true });
    });
    const resRentPanel = container.querySelector('#workbench-panel-renter')!;
    assert.ok(resRentPanel.textContent.includes(resRent.name));
    assert.match(resRentPanel.textContent, /ML Residential Rental Benchmark:/);

    // Switch to Commercial property and verify across Buyer, Renter, Investor, Provider tabs
    await act(async () => {
      selectEl.value = commercial.id;
      selectEl.dispatchEvent({ type: 'change', bubbles: true });
    });
    assert.match(
      container.querySelector('#workbench-panel-renter')!.textContent,
      /Random Forest Rent Model Not Applicable/
    );
    await act(async () => {
      container.querySelector('#workbench-tab-buyer')!.dispatchEvent({ type: 'click', bubbles: true });
    });
    assert.match(container.querySelector('#workbench-panel-buyer')!.textContent, /Estimated Monthly EMI/);
    await act(async () => {
      container.querySelector('#workbench-tab-investor')!.dispatchEvent({ type: 'click', bubbles: true });
    });
    assert.match(container.querySelector('#workbench-panel-investor')!.textContent, /5-Yr Cash-on-Cash ROI/);
    await act(async () => {
      container.querySelector('#workbench-tab-provider')!.dispatchEvent({ type: 'click', bubbles: true });
    });
    assert.ok(container.querySelector('#workbench-panel-provider')!.textContent.includes(commercial.name));

    await act(async () => {
      root.unmount();
    });
  });

  await t.test('2. SSR check across PG rental, residential rental, residential BUY, commercial, and plot properties', () => {
    const samples: Array<{ label: string; prop: Property; expectBuyInitial: boolean }> = [
      { label: 'PG rental', prop: pgRent, expectBuyInitial: false },
      { label: 'Residential rental', prop: resRent, expectBuyInitial: false },
      { label: 'Residential BUY', prop: resBuy, expectBuyInitial: true },
      { label: 'Commercial', prop: commercial, expectBuyInitial: commercial.specs?.transactionType === 'Buy' },
      { label: 'Plot', prop: plot, expectBuyInitial: true },
    ];

    for (const item of samples) {
      const html = renderToStaticMarkup(
        React.createElement(PropertyIntelligencePage, {
          properties: fullCatalog,
          selectedProperty: item.prop,
          onSelectProperty: () => {},
        })
      );
      const escapedName = item.prop.name.replaceAll('&', '&amp;');
      assert.ok(html.includes(escapedName), `Expected ${item.label} name in output`);
      if (item.expectBuyInitial) {
        assert.ok(
          html.includes('id="workbench-panel-buyer"'),
          `Expected ${item.label} to open Buyer tab initially`
        );
        assert.ok(html.includes('Karnataka Stamp Duty'));
        assert.ok(html.includes('Registration Fee'));
      } else {
        assert.ok(
          html.includes('id="workbench-panel-renter"'),
          `Expected ${item.label} to open Renter tab initially`
        );
        assert.ok(html.includes('Renter Affordability, Deposit &amp; Lease Context'));
      }
    }
  });
});
