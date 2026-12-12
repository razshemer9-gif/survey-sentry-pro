import{c as s,a as c}from"./App-yz7cfxdf.js";import{j as r}from"./index-dzrLG_zi.js";import{r as h}from"./vendor-react-Fwto6RMk.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const u=s("CloudOff",[["path",{d:"m2 2 20 20",key:"1ooewy"}],["path",{d:"M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193",key:"yfwify"}],["path",{d:"M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07",key:"jlfiyv"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=s("Images",[["path",{d:"M18 22H4a2 2 0 0 1-2-2V6",key:"pblm9e"}],["path",{d:"m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18",key:"nf6bnh"}],["circle",{cx:"12",cy:"8",r:"2",key:"1822b1"}],["rect",{width:"16",height:"16",x:"6",y:"2",rx:"2",key:"12espp"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const k=s("TriangleAlert",[["path",{d:"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",key:"wmoenq"}],["path",{d:"M12 9v4",key:"juzpu7"}],["path",{d:"M12 17h.01",key:"p32p05"}]]);function j({value:n,onChange:l,options:i,layout:a="row",clearable:o,label:p,className:d}){return r.jsx("div",{role:"radiogroup","aria-label":p,className:c("flex gap-2",a==="column"&&"flex-col",a==="wrap"&&"flex-wrap",d),children:i.map(e=>{const t=n===e.value;return r.jsxs(h.Fragment,{children:[r.jsxs("button",{type:"button",role:"radio","aria-checked":t,"data-tone":e.tone,onClick:()=>l(t&&o?void 0:e.value),className:c("ds-choice",a==="row"&&"flex-1 justify-center text-center"),children:[a==="column"&&r.jsx("span",{className:"ds-choice-dot","aria-hidden":!0}),r.jsx("span",{className:c(a==="column"&&"min-w-0 flex-1 whitespace-pre-line"),children:e.label})]}),t&&e.detail]},e.value)})})}export{u as C,y as I,k as T,j as a};
