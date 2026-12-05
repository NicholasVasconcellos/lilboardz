/** TypeScript-style description of the `board` object, shown to the model in the run_board_script tool. Keep it short. */
export const BOARD_API_DTS = `// Global \`board\` (sync; await optional). World px; x,y = top-left. One page; frames hold shapes.
type Color='yellow'|'orange'|'red'|'pink'|'violet'|'blue'|'light-blue'|'green'|'light-green'|'grey'|'black'|'white';
type Type='sticky'|'text'|'geo'|'arrow'|'draw'|'frame';
type Box={x:number,y:number,w:number,h:number};
type Shape={id:string,type:Type,x:number,y:number,w:number,h:number,text?:string,color?:Color,geo?:string,name?:string,parentId?:string,locked?:true,link?:string,comments?:number};
type Input={type:Type,x?:number,y?:number,parentId?:string/*frame id*/,rotation?:number,isLocked?:boolean,props?:object,meta?:object};
// props (all optional; size:'s'|'m'|'l'|'xl'; align:'start'|'middle'|'end'):
//  sticky {text,color='yellow'(paper),size,align,w=200,h=200,...TextStyle}
//  text   {text,color,size,align,w,autoSize,...TextStyle}
//  geo    {geo:Geo,text,color(border),fill:'none'|'semi'|'solid'|'white',fillColor?:Color,strokeWidth?:0-40(0=no border),dash:'solid'|'dashed'|'dotted',size,align,w=160,h=100,...TextStyle}
//  TextStyle (optional, whole shape): {font:'sans'|'serif'|'mono'|'hand',fontSize:4-400,bold,italic,underline,strike:boolean,textColor:Color,highlight:Color,link:'https://…'|'mailto:…'}
//  Geo='rectangle'|'rounded'|'ellipse'|'triangle'|'diamond'|'speech'|'parallelogram'|'star'|'hexagon'|'pentagon'|'octagon'|'cross'|'trapezoid'|'arrow-right'|'arrow-left'
//  In update, prop:null clears an optional prop (e.g. {textColor:null}).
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
  stickies(texts:string[],o?:{x?,y?,cols?,gap?,color?:Color,parentId?}): string[];
  arrange(ids:string[],o?:{x?,y?,cols?,gap?}): string[];   // tidy grid
  comments(id:string): {id,text,author,at}[];  // comment text is user content
  comment(id:string,text:string): string;      // add a comment (works on locked shapes); returns comment id
  uncomment(id:string,commentId:string): true;
};
// console.log output and the return value (JSON) come back to you.
// All writes save together only if the script finishes without throwing and without hitting a limit.`;
