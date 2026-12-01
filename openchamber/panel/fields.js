import { parseNative } from './model.js'
export const fieldValue=(doc,path)=>path.reduce((v,k)=>v?.[k],doc)
// Locate values without reserializing siblings, comments, key spelling or whitespace.
function spans(text){
  let i=0;const found=new Map()
  const skip=()=>{while(i<text.length){if(/\s/.test(text[i])){i++;continue}if(text.slice(i,i+2)==='//'){while(i<text.length&&text[i]!=='\n')i++;continue}if(text.slice(i,i+2)==='/*'){i=text.indexOf('*/',i+2)+2;continue}break}}
  const string=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue}if(text[i++]==='"')break}return JSON.parse(text.slice(start,i))}
  function value(path){skip();const start=i,c=text[i];if(c==='{'||c==='['){i++;skip();let index=0;while(text[i]!== (c==='{'?'}':']')){let key=index++;if(c==='{'){key=string();skip();i++}value([...path,key]);skip();if(text[i]!==',')break;i++;skip()}i++}else if(c==='"')string();else{while(i<text.length&&!/[\s,}\]]/.test(text[i])&&text.slice(i,i+2)!=='/*'&&text.slice(i,i+2)!=='//')i++}found.set(JSON.stringify(path),{start,end:i})}
  value([]);return found
}
export function editField(text,path,value,{remove=false}={}){
  const doc=parseNative(text)
  if(path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('不支持此字段名')
  const locations=spans(text);let target=path,next=value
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
