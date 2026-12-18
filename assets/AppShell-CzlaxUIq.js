import{j as e}from"./index-D37bR7sT.js";import{j as h,L as m}from"./vendor-react-Fwto6RMk.js";import{c as r,u as d,a as p}from"./App-DQM4kwEj.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const u=r("Building2",[["path",{d:"M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z",key:"1b4qmf"}],["path",{d:"M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2",key:"i71pzd"}],["path",{d:"M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2",key:"10jefs"}],["path",{d:"M10 6h4",key:"1itunk"}],["path",{d:"M10 10h4",key:"tcdvrf"}],["path",{d:"M10 14h4",key:"kelpxr"}],["path",{d:"M10 18h4",key:"1ulq68"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const x=r("FileStack",[["path",{d:"M21 7h-3a2 2 0 0 1-2-2V2",key:"9rb54x"}],["path",{d:"M21 6v6.5c0 .8-.7 1.5-1.5 1.5h-7c-.8 0-1.5-.7-1.5-1.5v-9c0-.8.7-1.5 1.5-1.5H17Z",key:"1059l0"}],["path",{d:"M7 8v8.8c0 .3.2.6.4.8.2.2.5.4.8.4H15",key:"16874u"}],["path",{d:"M3 12v8.8c0 .3.2.6.4.8.2.2.5.4.8.4H11",key:"k2ox98"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const v=r("House",[["path",{d:"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8",key:"5wwlr5"}],["path",{d:"M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",key:"1d0kgt"}]]);function f(){const{pathname:t}=h(),{isOwner:s}=d(),o=[{to:"/",label:"בית",icon:v,match:a=>a==="/"},{to:"/my-reports",label:"הדוחות שלי",icon:x,match:a=>a.startsWith("/my-reports")||a.startsWith("/report")},...s?[{to:"/company-reports",label:"דוחות החברה",icon:u,match:a=>a.startsWith("/company-reports")}]:[]];return e.jsx("nav",{"aria-label":"ניווט ראשי",className:"glass-nav fixed inset-x-0 bottom-0 z-40 border-t border-[var(--home-surface-border)] safe-bottom backdrop-blur-md",style:{background:"var(--home-nav)"},children:e.jsx("ul",{className:"mx-auto grid max-w-lg gap-2 px-3 py-2",style:{gridTemplateColumns:`repeat(${o.length}, minmax(0, 1fr))`},children:o.map(({to:a,label:i,icon:c,match:l})=>{const n=l(t);return e.jsx("li",{children:e.jsxs(m,{to:a,"aria-current":n?"page":void 0,className:p("flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-semibold transition-colors","focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--home-cta-top)]",n?"bg-[var(--home-nav-active)] text-foreground":"text-[var(--home-muted)] hover:text-foreground"),children:[e.jsx(c,{className:"h-5 w-5 shrink-0","aria-hidden":!0}),e.jsx("span",{className:"truncate",children:i})]})},a)})})})}function g({children:t,hideNav:s}){return e.jsxs("div",{className:"min-h-screen",style:{paddingBottom:"calc(5.5rem + env(safe-area-inset-bottom, 0px))"},children:[e.jsx("div",{className:"mx-auto max-w-lg w-full",children:t}),!s&&e.jsx(f,{})]})}export{g as A,u as B};
