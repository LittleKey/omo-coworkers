import { parseNative } from './model.js'
import { presetConfig, agentAliases } from './root-overlay.js'
export const fieldValue=(doc,path)=>path.reduce((v,k)=>v?.[k],doc)
// Optimistic checks use the preset's semantic value, never an effective root value
// or an absent canonical raw slot when an alias actually contributes the field.
export const sourceFieldValue=(doc,path)=>fieldValue(path[0]==='agents' && !Object.hasOwn(agentAliases,path[1]) ? presetConfig(doc) : doc,path)
// Locate values without reserializing siblings, comments, key spelling or whitespace.
function spans(text){
  let i=0;const found=new Map()
  const skip=()=>{while(i<text.length){if(/\s/.test(text[i])){i++;continue}if(text.slice(i,i+2)==='//'){while(i<text.length&&text[i]!=='\n')i++;continue}if(text.slice(i,i+2)==='/*'){i=text.indexOf('*/',i+2)+2;continue}break}}
  const string=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue}if(text[i++]==='"')break}return JSON.parse(text.slice(start,i))}
  function value(path){skip();const start=i,c=text[i];if(c==='{'||c==='['){i++;skip();let index=0,commaBefore;while(text[i]!== (c==='{'?'}':']')){let key=index++,keyStart=i;if(c==='{'){key=string();skip();i++}const child=[...path,key];value(child);skip();const entry=found.get(JSON.stringify(child));if(c==='{')entry.keyStart=keyStart;entry.commaBefore=commaBefore;if(text[i]!==',')break;entry.commaAfter=i;commaBefore=i;i++;skip()}i++}else if(c==='"')string();else{while(i<text.length&&!/[\s,}\]]/.test(text[i])&&text.slice(i,i+2)!=='/*'&&text.slice(i,i+2)!=='//')i++}found.set(JSON.stringify(path),{start,end:i})}
  value([]);return found
}
export function editField(text,path,value,{remove=false}={}){
  if(remove && path[0]==='agents' && path.length>=3){
    const names=[path[1],...Object.keys(agentAliases).filter(name=>agentAliases[name]===path[1])]
    // A clear removes all declarations of this leaf; deleting only the canonical
    // one would immediately resurrect its alias contribution on the next render.
    for(const name of names) text=editLiteralField(text,['agents',name,...path.slice(2)],value,{remove:true,missingOkay:true})
    return text
  }
  return editLiteralField(text,path,value,{remove})
}
function editLiteralField(text,path,value,{remove=false,missingOkay=false}={}){
  let doc=parseNative(text)
  if(path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('不支持此字段名')
  // Root-only agents are visible without being part of the preset source. A
  // deliberate leaf edit creates only its missing source ancestors, never a
  // copy of the effective root agent. Insertion preserves existing JSONC bytes.
  if(!remove && path[0]==='agents') for(let depth=1;depth<path.length;depth++){
    const parentPath=path.slice(0,depth)
    if(fieldValue(doc,parentPath)!==undefined)continue
    text=insertObjectField(text,parentPath.slice(0,-1),parentPath.at(-1),{})
    doc=parseNative(text)
  }
  const locations=spans(text);let target=path,next=value
  const location=locations.get(JSON.stringify(path))
  if(remove && !location && missingOkay)return text
  if(remove && location?.keyStart!==undefined){
    const ranges=[[location.keyStart,location.end]]
    if(location.commaAfter!==undefined)ranges.push([location.commaAfter,location.commaAfter+1])
    // The preceding separator belongs to source order, not JS key enumeration
    // (integer-like names enumerate numerically even when written otherwise).
    else if(location.commaBefore!==undefined)ranges.push([location.commaBefore,location.commaBefore+1])
    for(const [start,end] of ranges.sort((a,b)=>b[0]-a[0]))text=text.slice(0,start)+text.slice(end)
    parseNative(text);return text
  }
  if(!remove && !location && path[0]==='agents')return insertObjectField(text,path.slice(0,-1),path.at(-1),value)
  if(remove||!locations.has(JSON.stringify(path))){target=path.slice(0,-1);next=structuredClone(fieldValue(doc,target));if(!next||typeof next!=='object')throw Error('字段所在对象已改变');const key=path.at(-1);if(remove){if(Array.isArray(next))next.splice(Number(key),1);else delete next[key]}else next[key]=value}
  const span=locations.get(JSON.stringify(target));if(!span)throw Error('字段已改变，请重新检查')
  const result=text.slice(0,span.start)+JSON.stringify(next,null,2)+text.slice(span.end);parseNative(result);return result
}
export function typedValue(raw,type){
  if(type==='number'){if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)||!Number.isFinite(Number(raw)))throw Error('请输入完整的有限数字');return Number(raw)}
  return raw
}
// Insert only the new member at an existing object's opening brace; keep all
// pre-existing JSONC bytes (including comments and trailing commas) untouched.
export function insertObjectField(text,path,key,value){
  const doc=parseNative(text), parent=fieldValue(doc,path)
  if(!parent||typeof parent!=='object'||Array.isArray(parent))throw Error('字段所在对象不是对象，原文已保留')
  if(['__proto__','constructor','prototype'].includes(key)||path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('不支持此字段名')
  if(Object.hasOwn(parent,key))throw Error('字段已存在')
  const span=spans(text).get(JSON.stringify(path));if(!span)throw Error('字段所在对象已改变')
  const at=span.start+1
  const result=text.slice(0,at)+JSON.stringify(key)+': '+JSON.stringify(value)+(Object.keys(parent).length?',':'')+text.slice(at)
  parseNative(result);return result
}
