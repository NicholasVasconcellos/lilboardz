/** TypeScript-style description of the `board` object, shown to the model in the run_board_script tool. Keep it short. */
export const BOARD_API_DTS = `// Global \`board\` (sync; await optional). World px; x,y = top-left. One page; frames hold shapes.
type Color='yellow'|'orange'|'red'|'pink'|'violet'|'blue'|'light-blue'|'green'|'light-green'|'grey'|'black'|'white';
type Type='sticky'|'text'|'geo'|'arrow'|'draw'|'frame'|'emoji'|'gif';
type Box={x:number,y:number,w:number,h:number};
type Shape={id:string,type:Type,x:number,y:number,w:number,h:number,text?:string,emoji?:string,color?:Color,geo?:string,name?:string,parentId?:string,locked?:true};
type Input={type:Type,x?:number,y?:number,parentId?:string/*frame id*/,rotation?:number,isLocked?:boolean,props?:object,meta?:object};
// props (all optional; size:'s'|'m'|'l'|'xl'; align:'start'|'middle'|'end'):
//  sticky {text,color='yellow',size,align,w=200,h=200}
//  text   {text,color,size,align,w,autoSize}
//  geo    {geo:'rectangle'|'rounded'|'ellipse'|'triangle'|'diamond',text,color,fill:'none'|'semi'|'solid'|'white',dash:'solid'|'dashed'|'dotted',size,align,w=160,h=100}
//  frame  {name,w=800,h=600}
//  arrow  {start:{x,y},end:{x,y},bend,kind:'straight'|'elbow'|'curved',text,color,dash,size,arrowheadStart,arrowheadEnd:'none'|'arrow'|'dot'}
//  draw   {points:[x,y][],color,size,isHighlighter}
//  emoji  {emoji:'🎉' (one emoji, skin tones/ZWJ ok),sticker:boolean=false /*white die-cut look*/,w=96,h=96}
//  gif    {gifId:'<GIPHY media id>',alt,w=240,h=180,provider:'giphy'} // id only, never a URL
declare const board: {
  summary(): {shapeCount:number,counts:Record<Type,number>,bounds:Box|null,frames:{id,name,x,y,w,h,children}[]};
  find(q?:{type?:Type|Type[],parentId?:string,text?:string,within?:Box,ids?:string[],limit?:number/*<=500*/,offset?:number}):{shapes:Shape[],total:number,nextOffset:number|null};
  get(id:string): object;                 // full record
  connections(shapeId?:string): {id,from?,to?,label?}[];
  create(s:Input|Input[]): string[];      // new ids
  update(p:{id:string,x?,y?,parentId?,rotation?,isLocked?,props?:object,meta?:object,order?:'front'|'back'}|Array<...>): string[];
  remove(ids:string|string[]): string[];  // also removes frame contents
  connect(fromId:string,toId:string,props?:object): string; // bound arrow
  stickies(texts:string[],o?:{x?,y?,cols?,gap?,color?:Color,parentId?}): string[];
  arrange(ids:string[],o?:{x?,y?,cols?,gap?}): string[];   // tidy grid
};
// console.log output and the return value (JSON) come back to you.
// All writes save together only if the script finishes without throwing and without hitting a limit.`;
