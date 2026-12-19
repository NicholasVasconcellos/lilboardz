/** TypeScript-style description of the `board` object, shown to the model in the run_board_script tool. Keep it short. */
import { shapeKinds } from '../schema.js';

const ids = (cat: string) => shapeKinds({ category: cat }).map((k) => k.id).join(',');
const BASIC = ids('basic');
const FLOWCHART = ids('flowchart').split(',').filter((id) => !ids('basic').split(',').includes(id)).join(',');
const BPMN = ids('bpmn').split(',').filter((id) => !FLOWCHART.split(',').includes(id) && !BASIC.split(',').includes(id)).join(',');

export const BOARD_API_DTS = `// Global \`board\` (sync; await optional). World px; x,y = top-left. One page; frames hold shapes.
type Color='yellow'|'orange'|'red'|'pink'|'violet'|'blue'|'light-blue'|'green'|'light-green'|'grey'|'black'|'white'|\`#\${string}\`; // palette names follow the theme; '#rrggbb' = fixed custom color
type Type='sticky'|'text'|'geo'|'arrow'|'draw'|'frame'|'emoji'|'gif'|'icon'|'embed'|'activity'|'joincard';
type Box={x:number,y:number,w:number,h:number};
type Shape={id:string,type:Type,x:number,y:number,w:number,h:number,text?:string,emoji?:string,color?:Color,geo?:string,name?:string,parentId?:string,locked?:true,groupId?:string,link?:string,comments?:number,rotation?:number/*deg*/,flipX?:true,flipY?:true};
type Input={type:Type|'node'/*theme's default node*/,x?:number,y?:number,parentId?:string/*frame id*/,rotation?:number/*radians*/,isLocked?:boolean,props?:object,meta?:object};
// props (all optional; size:'s'|'m'|'l'|'xl'; align:'start'|'middle'|'end'):
//  sticky {text,color='yellow'(paper),size,align,w=200,h=200,...TextStyle}
//  text   {text,color,size,align,w,autoSize,...TextStyle}
//  geo    {geo:GeoKind,text,color(border),fill:'none'|'semi'|'solid'|'white',fillColor?:Color,strokeWidth?:0-40(0=no border),dash:'solid'|'dashed'|'dotted'|'dashdot',size,align,w,h(default: the kind's natural size),flipX?,flipY?:boolean(mirrored),...TextStyle}
//  TextStyle (optional, whole shape; omit font = theme font, omit fontSize = auto-fit to the sticky/shape, null clears): {font:'sans'|'serif'|'mono'|'hand',fontSize:4-400,bold,italic,underline,strike:boolean,textColor:Color,highlight:Color,link:'https://…'|'mailto:…'}
// GeoKind: basic ${BASIC}
//   flowchart ${FLOWCHART}
//   bpmn ${BPMN}
//   (pack shapes: 'packId/shapeId'). board.shapeKinds({query}) gives labels + sizes.
//  In update, prop:null clears an optional prop (e.g. {textColor:null}).
//  frame  {name,w=800,h=600}
//  arrow  {start:{x,y},end:{x,y},bend,kind:'straight'|'elbow'|'curved',text,color,dash,size,arrowheadStart,arrowheadEnd:'none'|'arrow'|'dot'}
//  draw   {points:[x,y][],color,size,isHighlighter}
//  emoji  {emoji:'🎉' (one emoji, skin tones/ZWJ ok),sticker:boolean=false /*white die-cut look*/,w=96,h=96}
//  gif    {gifId:'<GIPHY media id>',alt,w=240,h=180,provider:'giphy'} // id only, never a URL
//  embed  {url:'https://…' (YouTube/Vimeo/Loom/Figma/Google Docs link, or any https page),title,w,h} // url is parsed into a provider source; people click the card to load it. Only https; no IPs or localhost.
//  activity {def:ActivityDef,w=480,h=360} — audience activity card; prefer board.createActivity (def is checked by its kind)
//  joincard {w=360,h=420,hideQr=false} — shows people how to join the live audience session
//  icon   {svg:'<svg viewBox=...>…</svg>' (cleaned; currentColor follows color),name,color,fill?:'none'|'semi'|'solid'|'white'(background box, default none),fillColor?:Color(default white),strokeColor?:Color(box outline),w=64,h=64} — for pack shapes use the add_pack_shapes tool
type ActivityDef={kind:string,title:string,anonymous?:boolean/*default true*/,hideResults?:boolean,presenterCanAnswer?:boolean,...}; // kinds and examples: create_activity tool
type WordCloudDef={kind:'wordcloud',title:string,maxPerPerson?:number/*1-10, default 3*/,maxWords?:number/*10-100 shown, default 50*/,hidden?:string[]/*word keys*/,merges?:{from:string,into:string}[]}; // response {words:string[]} (<= maxPerPerson, up to 30 chars each)
type WordCloudOp={op:'hide'|'unhide'|'unmerge',words:string[]}|{op:'merge',from:string[],into:string}; // words are matched case-insensitively
// kind 'choice' (Multiple choice): {kind:'choice',title,options:{text:string}[] /*2-12, text<=80*/,maxVotes?:number/*1-20 picks per person, default 1*/,showAs?:'count'|'percent',chart?:'bars'|'donut' /*donut only with maxVotes 1*/}; response {picks:number[]} (0-based, distinct, <= maxVotes); results {respondents,votes,counts:number[],percents:number[]}
// ranking: {kind:'ranking',title,items:string[]/*2-10 unique texts; ids are generated*/,allowPartial?:boolean/*default false*/,shuffle?:boolean/*default true*/}; results {voters,rows:{id,sum2/*2x position sum: avg = sum2/(2*voters)*/,ranked,dist,rank}[]} best first; prefer activityResults(id).rows[].text 'N. item (avg x.x)'
//  points (100 points): {kind:'points',title,items:(string|{text,color?})[]/*2..10*/,total?:number/*10..1000, default 100*/,step?:1|5|10|25|50|100/*default 10*/,mustSpendAll?:boolean}; results {respondents,total,unspentAvg,items:{id,sum,avg,givers}[]} in def order
// matrix (2x2): {kind:'matrix',title,items:(string|{text,color?})[] /*1-10*/,preset?:'prioritization'|'urgent-important'|'risk'|'alignment'|'investment'|'custom',xAxis?:{name,low?,high?},yAxis?:{name,low?,high?},quadrants?:{topLeft?,topRight?,bottomLeft?,bottomRight?},showSpread?:boolean,requireAll?:boolean}; results: items[{id,n,x,y,sx,sy}] on 0-100, y up
// open-ended: {kind:'open',title,maxPerPerson?:1..10 /*3*/,layout?:'grid'|'flow',sort?:'newest'|'top',likes?:boolean,color?:Color /*yellow*/}
type OpenResults={total:number,hidden:number,respondents:number,more:number,masked?:true,answers:{id:string,text:string,at:number,likes:number,name?:string,hidden?:true}[]};
//  scale: {kind:'scale',title,statements:string[] /*1-6; one '' = single rating*/,preset?:'agree'|'ten'|'faces'|'stars',steps?:2..10,style?:'numbers'|'stars'|'faces' /*faces: 2..5*/,minLabel?,maxLabel?}; results per statement: counts, n, skipped, avg, median
// qa (Q&A) def: {kind:'qa',title,moderation?:false,upvotes?:true,sort?:'top'|'recent',maxPerPerson?:5/*1-10*/,maxLength?:200/*50-300*/}; results {counts:{total,pending,live,answered,hidden,people,votes},current,live[],answered[]} (rows {id,text,votes,at,name?,answeredAt?}). Asking, voting and moderating need the engage tools.
// pin (Pin on image): {kind:'pin',title,maxPins?:1..10,display?:'dots'|'heatmap',correct?:{shape:'rect'|'ellipse',x,y,w,h}[] /*fractions 0..1, max 4*/,imageBase64?:string /*JPEG|PNG|WebP <=150kB, <=1280px*/,imageMediaId?:string,imageFromShapeIds?:string[] /*a tab captures*/,imageAlt?:string}
// quiz: {kind:'quiz',title,options:(string|{text:string})[] /*2-6*/,correct:number[] /*0-based, distinct, at least one*/,timeLimitSec?:5..120|null /*default 30*/,speedBonus?:boolean /*default true*/,reveal?:'manual'|'auto'} (never anonymous); results {answered,counts:number[],revealed,correctCount,scores:{name,option,correct,ms,points/*<=1000*/}[] /*empty until revealed*/,endsAt,closedAt}
// leaderboard: {kind:'leaderboard',title?} (sums the revealed quizzes of the session; nothing to answer); results {quizzes,players,rows:{rank,name,points,correct,ms}[]}
type Activity={id:string,kind:string,title:string,state:'draft'|'open'|'closed',hidden:boolean,revision:number,respondents:number};
type Version={id:string,at:string/*ISO*/,kind:'auto'|'manual'|'before-restore'|'restore',name?:string,by:{name:string,isAgent?:true,you?:true},editors?:object[],records:number,bytes:number,restoredFrom?:{id,at,name?}};
type FindQuery={type?:Type|Type[],parentId?:string,text?:string,within?:Box,ids?:string[],limit?:number/*<=500*/,offset?:number};
type Side = 'top'|'right'|'bottom'|'left'|'auto'|{x:number,y:number}; // {x,y}: 0..1 of the shape box, projected onto its outline
declare const board: {
  summary(): {name:string,icon:string,shapeCount:number,counts:Record<Type,number>,bounds:Box|null,frames:{id,name,x,y,w,h,children}[]};
  find(q?:{type?:Type|Type[],parentId?:string,text?:string,within?:Box,ids?:string[],groupId?:string/*members of a group*/,sameAs?:string/*shape id: same type, geo kind*/,excludeIds?:string[],connectedTo?:{id:string,direction?:'in'|'out'|'both',depth?:number/*1..10, default 1*/}/*linked by arrows*/,limit?:number/*<=500*/,offset?:number}):{shapes:Shape[],total:number,nextOffset:number|null};
  get(id:string): object;                 // full record
  connections(shapeId?:string): {id,from?,to?,fromAnchor?,toAnchor?,label?}[]; // anchor: {x,y} 0..1 of the shape box, or 'auto' (legacy, re-clips)
  flowSteps(startIds?:string|string[],o?:{maxSteps?:number}): {start:string[],steps:{step:number,nodes:{id,type,text?}[],arrows:{id,from,to?,label?}[],loopBacks:{id,from,to?,label?}[],deadEnds:{id,from,to?,label?}[]}[],reached:number,unreached:number,truncated:boolean}; // waves downstream along arrows (arrowheads give direction; equal heads = two-way); default start = shapes with no incoming arrow
  create(s:Input|Input[]): string[];      // new ids
  update(p:{id:string,x?,y?,parentId?,rotation?,isLocked?,props?:object,meta?:object,order?:'front'|'back'}|Array<...>): string[];
  remove(ids:string|string[]): string[];  // also removes frame contents
  connect(fromId:string,toId:string,props?:object,ends?:{from?:Side,to?:Side},o?:{skipExisting?:boolean}): string; // bound arrow; ends fixed at side midpoints (default 'auto' = side facing the other shape); skipExisting returns an arrow already linking the two
  connectSequence(ids:string[],o?:{order?:'given'|'auto',skipExisting?:boolean,props?:object}): {arrows:string[],skipped:{from:string,to:string,existing:string}[]}; // chain a->b->c; 'auto' = reading order; already-linked pairs skipped
  setConnectionAnchor(arrowId:string,terminal:'start'|'end',anchor:Side): {x,y}; // slide one end along its shape's edge
  connectorRoute(arrowId:string): {x,y}[]; // points an elbow connector is drawn through; segment k = route[k]->route[k+1]
  moveConnectorSegment(arrowId:string,segment:number,to:number): {x,y}[]; // shift one elbow segment to x (vertical) / y (horizontal); ends stay attached
  shapeKinds(q?:{query?:string,category?:'basic'|'flowchart'|'bpmn'}): {id,label,categories,w,h}[];
  stickies(texts:string[],o?:{x?,y?,cols?,gap?,color?:Color,parentId?}): string[];
  arrange(ids:string[],o?:{x?,y?,cols?,gap?}): string[];   // grid in the order given (see tidy for existing layouts)
  reverse(arrowIds:string|string[]): string[];            // swap arrowheads
  resetAspect(ids:string|string[]): string[];             // undo stretch: natural w:h, same center + longer side; returns changed ids
  next(fromId:string,dir:'top'|'right'|'bottom'|'left',o?:{text?,props?,arrow?:object,mode?:'chain'|'fork'}): {id,arrow}; // copy beside + bound arrow; mode 'fork' stacks siblings
  addAtArrowEnd(arrowId:string,o?:{terminal?:'start'|'end',type?:'geo'|'sticky',geo?:string,text?,props?}): {id,terminal}; // shape at a loose arrow end, bound (copies the other end's shape, else the theme's default node)
  flow(fromId:string,steps:{dir:'top'|'right'|'bottom'|'left',text?,branch?:boolean,from?:number|'start',props?}[],o?:{arrow?:object}): {nodes:string[],arrows:string[]}; // fast build: chain, branch forks, from jumps back; a failing step throws after earlier steps were made (the message names the last node)
  command(line:string,o?:{x?,y?,parentId?}): {ids:string[],refs:Record<string,string>,arrows:string[],warnings:string[]}; // text command, e.g. '#kanban To do, Doing, Done' or '#swimlane vertical, Design, Build'; x,y = top-left; board.commands() lists them
  commands(): {name,aliases,summary,usage,params}[];
  group(ids:string[]): string;            // >=2 shapes; returns groupId (selected/moved together in the app)
  ungroup(ids:string[]): string[];
  groupMembers(ids:string[]): string[];   // ids + everything grouped with them
  lock(ids:string[],locked?:boolean): string[]; // locked shapes can't be moved, edited, rotated or deleted (can be grouped/reordered/framed)
  align(ids:string[],kind:'left'|'center'|'right'|'top'|'middle'|'bottom'): string[];
  distribute(ids:string[],axis:'x'|'y'): string[]; // >=3 shapes, equal gaps
  // align/distribute/tidy/layout skip locked shapes and connected arrows, move frames with their children and groups as one block.
  tidy(ids:string[],o?:{gap?,cols?}): {updated:string[],skipped:string[]};   // snap into a grid, keeps order and spacing
  layout(ids:string[],o?:{direction?:'right'|'down',rankGap?,nodeGap?}): {updated:string[],skipped:string[]}; // flow along arrows; resets bends, ends face the flow
  frame(ids:string[],o?:{name?,padding?}): string;  // wrap shapes in a new frame; returns frame id
  // Rotate & flip (app's right-click menu). Frames and locked shapes are skipped. Locked shapes can still be grouped, reordered and framed.
  rotate(ids:string[],degrees:number): string[];      // turn clockwise around the shapes' combined center
  setRotation(ids:string[],degrees:number): string[]; // each shape's own angle (0 = upright)
  flip(ids:string[],axis:'horizontal'|'vertical'): string[]; // mirror across the combined center; text isn't mirrored
  // Comments: threads pinned to a shape (moves with it) or to a board point.
  comments(q?:{status?:'open'|'resolved'|'all'/*default open*/,shapeId?:string,text?:string,limit?,offset?}):{threads:{id,x,y,shapeId?,resolved,author,createdAt,comments:{id,author,text,hasImage?,createdAt}[]}[],total,nextOffset};
  comment(c:{text:string,shapeId?:string,x?:number,y?:number}): string; // new thread id
  reply(threadId:string,text:string): string;
  resolveComment(threadId:string,resolved?:boolean/*default true*/): string;
  moveComment(threadId:string,to:{shapeId?:string,x?:number,y?:number}): string; // only your own threads
  deleteComment(id:string): string[];     // thread (with replies) or one reply
  info(): {name:string,icon:string};
  // Version history (read-only here; use the save_version / restore_version tools to change it). Authors are as claimed.
  versions(q?:{namedOnly?:boolean,limit?:number/*<=100, default 50*/}): {versions:Version[],total:number,limits:{named,unnamed}};
  version(id:string,find?:FindQuery): {version:Version,summary:object/*like summary()*/,diff:{added,updated,removed,boardInfo:boolean}/*if restored*/,shapes?:{shapes:Shape[],total,nextOffset}};
  setInfo(p:{name?:string,icon?:string/*icon id from update_board's list, '' removes*/}): {name:string,icon:string};
  // Themes restyle the whole board (colors, fonts, effects). New shapes get the theme's defaults.
  defaultNode(): {type:'sticky'}|{type:'geo',geo:string}; // what a new node is on this board (theme default)
  themes(): {id,name,description,mode,current:boolean,defaults/*incl. node?:'sticky'|'geo', geo.geo?*/,fonts,typography/*per sticky|geo|text|label: {font,weight,boldWeight,letterSpacing,lineHeight}*/}[];
  theme(): string;                        // current theme id
  setTheme(id:string,o?:{applyToAll?:boolean,colors?:boolean,sizes?:boolean/*reset fontSize to auto-fit*/}): {theme:string,restyled:string[]};
  applyTheme(o?:{ids?:string[],colors?:boolean/*also reset colors*/,sizes?:boolean/*reset fontSize to auto-fit*/}): string[]; // restyle to theme defaults (text drops own font)
  // Audience activities (cards). Starting, answering and live results need the engage tools (engage_session, activity, respond_activity, get_activity_results); scripts see the card's last stored results.
  activities(): (Activity&Box)[];
  activity(id:string): Activity;
  activityResults(id:string): {activity:Activity,def:object,results:object|null,rows:{text:string,value?:number}[]};
  createActivity(def:ActivityDef,o?:{x?,y?,w?,h?,parentId?:string/*frame*/}): string; // draft card id
  exportActivity(id:string): {frameId:string,stickies:number}; // results as a frame of stickies right of the card
  activityKindOp(id:string,payload:WordCloudOp|{op:string,[k:string]:unknown}): ActivityDef; // edits the def (undoable); kinds with def ops only
  updatePin(id:string,patch:{display?:'dots'|'heatmap',revealCorrect?:boolean}): ActivityDef; // pin on image card: card view and showing the correct area (undoable; a live session republishes it)
  // Board default styles for new shapes (below props you pass, above the theme). Types: sticky|geo|text|arrow|draw.
  defaultStyles(): {board:object,theme:object,effective:object};
  setDefaultStyles(s:{sticky?:{color,size,align,w,h,font,fontSize,textColor},geo?:{geo,color,fill,fillColor,dash,strokeWidth,size,align,w,h,font,fontSize,textColor},text?:{color,size,align,font,fontSize},arrow?:{color,dash,size,kind,arrowheadStart,arrowheadEnd},draw?:{color,size}}|null): {board:object,effective:object}; // partial merge; key:null clears, type:null clears the type, null clears all
};
// console.log output and the return value (JSON) come back to you.
// All writes save together only if the script finishes without throwing and without hitting a limit.`;
