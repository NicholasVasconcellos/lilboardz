/** TypeScript-style description of the `board` object, shown to the model in the run_board_script tool. Keep it short. */
import { shapeKinds } from '../schema.js';

const ids = (cat: string) => shapeKinds({ category: cat }).map((k) => k.id).join(',');
const BASIC = ids('basic');
const FLOWCHART = ids('flowchart').split(',').filter((id) => !ids('basic').split(',').includes(id)).join(',');
const BPMN = ids('bpmn').split(',').filter((id) => !FLOWCHART.split(',').includes(id) && !BASIC.split(',').includes(id)).join(',');

export const BOARD_API_DTS = `// Global \`board\` (sync; await optional). World px; x,y = top-left. One page; frames hold shapes.
type Color='yellow'|'orange'|'red'|'pink'|'violet'|'blue'|'light-blue'|'green'|'light-green'|'grey'|'black'|'white';
type Type='sticky'|'text'|'geo'|'arrow'|'draw'|'frame';
type Box={x:number,y:number,w:number,h:number};
type Shape={id:string,type:Type,x:number,y:number,w:number,h:number,text?:string,color?:Color,geo?:string,name?:string,parentId?:string,locked?:true};
type Input={type:Type,x?:number,y?:number,parentId?:string/*frame id*/,rotation?:number,isLocked?:boolean,props?:object,meta?:object};
// props (all optional; size:'s'|'m'|'l'|'xl'; align:'start'|'middle'|'end'):
//  sticky {text,color='yellow',size,align,w=200,h=200}
//  text   {text,color,size,align,w,autoSize}
//  geo    {geo:GeoKind,text,color,fill:'none'|'semi'|'solid'|'white',dash:'solid'|'dashed'|'dotted',size,align,w,h} (w,h default to the kind's natural size)
// GeoKind: basic ${BASIC}
//   flowchart ${FLOWCHART}
//   bpmn ${BPMN}
//   (pack shapes: 'packId/shapeId'). board.shapeKinds({query}) gives labels + sizes.
//  frame  {name,w=800,h=600}
//  arrow  {start:{x,y},end:{x,y},bend,kind:'straight'|'elbow'|'curved',text,color,dash,size,arrowheadStart,arrowheadEnd:'none'|'arrow'|'dot'}
//  draw   {points:[x,y][],color,size,isHighlighter}
declare const board: {
  summary(): {shapeCount:number,counts:Record<Type,number>,bounds:Box|null,frames:{id,name,x,y,w,h,children}[]};
  find(q?:{type?:Type|Type[],parentId?:string,text?:string,within?:Box,ids?:string[],limit?:number/*<=500*/,offset?:number}):{shapes:Shape[],total:number,nextOffset:number|null};
  get(id:string): object;                 // full record
  connections(shapeId?:string): {id,from?,to?,label?}[];
  create(s:Input|Input[]): string[];      // new ids
  update(p:{id:string,x?,y?,parentId?,rotation?,isLocked?,props?:object,meta?:object,order?:'front'|'back'}|Array<...>): string[];
  remove(ids:string|string[]): string[];  // also removes frame contents
  connect(fromId:string,toId:string,props?:object): string; // bound arrow
  shapeKinds(q?:{query?:string,category?:'basic'|'flowchart'|'bpmn'}): {id,label,categories,w,h}[];
  stickies(texts:string[],o?:{x?,y?,cols?,gap?,color?:Color,parentId?}): string[];
  arrange(ids:string[],o?:{x?,y?,cols?,gap?}): string[];   // tidy grid
};
// console.log output and the return value (JSON) come back to you.
// All writes save together only if the script finishes without throwing and without hitting a limit.`;
