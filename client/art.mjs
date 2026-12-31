// Hand-drawn 13-unit sprites. Each frame is rasterized once.
const ink='#071227', cream='#fff6be', aqua='#62ffdb', orange='#ff8537'
const inks=['#ff8467','#f9b057','#d399f9','#76c9d8','#ef779b','#89d57f']
function sprite(type){
 const c=document.createElement('canvas')
 c.width=c.height=19
 const g=c.getContext('2d')
 g.translate(9,9)
 const box=(x,y,w,h,color)=>{g.fillStyle=color;g.fillRect(x,y,w,h)}
 const line=(x,y,X,Y,color,t=1)=>{
   const n=Math.max(Math.abs(X-x),Math.abs(Y-y),1)
   for(let i=0;i<=n;i++)box(Math.round(x+(X-x)*i/n),Math.round(y+(Y-y)*i/n),t,t,color)
 }
 const dot=(x,y,r,color)=>{
   for(let j=-r;j<=r;j++){
     const n=Math.round(Math.sqrt(r*r-j*j))
     box(x-n,y+j,2*n+1,1,color)
   }
 }
 const pair=fn=>{for(const a of [-1,1])fn(a)}
 const color=inks[(type*5)%6],shade=['#ac4250','#98412c','#6f458b','#376787','#91365d','#246d6c'][(type*5)%6]
 const shell=(x,y,r)=>{
   dot(x,y,r+1,ink);dot(x,y,r,shade);dot(x,y-1,r-1,color)
   box(x-1,y-r,2,1,cream)
 }
 const eyes=(y=0)=>{box(-3,y-1,7,3,ink);box(-2,y,2,1,cream);box(1,y,2,1,cream)}
 const legs=(x=4,y=4)=>pair(a=>{line(a*2,2,x*a,y,ink,2);box(a*x,y+1,2,1,color)})
 const arm=(x,y,X,Y)=>{line(x-1,y-1,X-1,Y-1,ink,3);line(x,y,X,Y,color)}
 const wing=(a,y=0)=>{for(let i=0;i<5;i++)line(a*2,y+i,a*(8-i),y-3+i*2,i%2?shade:color)}
 const star=(x,y,k)=>{line(x-k,y,x+k,y,cream);line(x,y-k,x,y+k,cream)}
 switch(type){
 case 0:
   box(-4,1,9,7,ink);box(-3,3,7,3,'#237294');box(-1,3,3,3,'#194061')
   line(1,2,7,-2,'#ef4422',2);box(5,-2,4,1,orange)
   dot(0,-1,5,ink);box(-4,-1,8,3,'#ac5338');box(-4,-1,2,2,cream);box(-1,-1,2,2,'#ffda74')
   line(-6,-3,1,-7,ink,2);line(1,-7,6,-3,ink,2)
   line(-6,-3,1,-7,'#9be8cd');line(0,-6,5,-3,'#277691')
   box(-8,-3,16,2,ink);box(-7,-3,12,1,'#ffcc5f');box(-4,2,8,2,'#ff531c')
   box(-8,2,4,5,ink);box(-7,3,2,3,'#ff882a');box(-7,4,1,2,cream)
   break
 case 1: legs(3,6);shell(0,1,4);shell(0,-3,3);eyes(-2);box(-1,3,2,2,color);break
 case 2: pair(a=>{arm(a*2,1,a*6,-3);box(a*6-1,-5,3,3,color);legs(6);legs(4,5)});shell(0,1,3);eyes();break
 case 3: for(let i=-4;i<=4;i+=2)arm(0,3,i,-5+Math.abs(i)/2);box(-5,2,11,3,shade);eyes(1);break
 case 4: legs(3,5);shell(0,-2,4);eyes(-3);box(-6,0,13,6,ink);box(-5,1,11,4,color);box(-1,0,3,6,cream);break
 case 5: pair(a=>arm(a*6,-4,a*2,2));shell(0,0,4);eyes(-1);arm(0,1,0,8);break
 case 6: legs();shell(-2,-1,4);eyes();arm(1,-2,6,-2);box(5,-4,3,5,shade);box(5,-3,2,2,cream);break
 case 7: for(let i=6;i>=0;i-=2)dot(i-1,5-i,1+i%3,shade);shell(-2,-2,3);eyes(-2);break
 case 8: shell(-3,0,3);shell(3,-1,3);pair(a=>arm(a*6,-2,a*4,-6));eyes(1);break
 case 9: arm(-4,4,4,4);arm(0,-5,4,-7);shell(0,0,4);box(-5,-1,11,3,cream);box(-2,0,4,2,shade);break
 case 10: pair(a=>arm(a*3,3,a*7,-4));shell(0,0,4);eyes(1);box(-1,-6,2,6,cream);box(-3,-4,6,2,cream);break
 case 11: pair(a=>wing(a));dot(0,0,3,ink);arm(-2,-1,-4,3);line(-4,3,-2,4,cream);break
 case 12: for(let i=0;i<8;i++){const a=i*Math.PI/4;arm(0,0,Math.round(7*Math.cos(a)),Math.round(7*Math.sin(a)))}
   shell(0,0,4);eyes();box(-1,2,3,2,ink);break
 case 13: pair(a=>{wing(a);wing(a,-2)});arm(0,1,3,7);shell(0,0,3);eyes();break
 case 14: pair(a=>arm(a*3,3,a*6,-3));shell(0,2,4);eyes(2);box(-7,5,15,2,shade);break
 case 15: legs(6);shell(0,0,5);pair(a=>arm(0,3,a*4,-3));box(-1,-6,3,8,cream);eyes(2);break
 case 16: shell(0,0,3);arm(0,-7,0,6);arm(-4,-4,4,-4);pair(a=>arm(0,6,6*a,2));eyes();break
 case 17: pair(a=>{shell(4*a,1,3);arm(a*4,-3,a*7,-6)});box(-6,1,13,1,ink);star(0,1,2);break
 case 18: pair(a=>{arm(a*6,-5,a*2,0);arm(a*6,5,a*2,0)});shell(0,0,3);eyes();break
 case 19: box(-5,-4,11,10,ink);box(-4,-3,9,8,shade);for(let i=-4;i<=4;i+=4)shell(i,-4,2);eyes(2);break
 case 20: legs(5,6);for(let j=-4;j<5;j+=4){box(-5,j,11,3,shade);box(-5,j,11,1,color)}eyes();arm(6,-5,6,3);break
 case 21: shell(0,0,5);for(let i=0;i<37;i++){const a=i*.36;box(Math.round(i*.17*Math.cos(a)),Math.round(i*.17*Math.sin(a)),2,1,ink)}break
 case 22: arm(1,-7,1,6);for(let i=0;i<7;i++)box(0,4-i,8-i,1,color);line(-6,4,7,4,shade,2);eyes(3);break
 case 23: for(let i=0;i<6;i++){const a=i*Math.PI/3;arm(0,0,Math.round(7*Math.cos(a)),Math.round(7*Math.sin(a)))}shell(0,0,3);star(0,0,1);break
 case 24: legs(3,6);shell(-2,-2,4);eyes(-2);for(let i=1;i<=7;i++)box(i,2-(i>>1),1,1+2*(i>>1),i===7?cream:color);break
 case 25: pair(a=>{wing(a);arm(a*2,-2,a*3,-7);arm(a*4,2,0,7)});box(-5,-3,11,7,shade);eyes();box(-1,0,3,6,cream);break
 case 26: shell(0,0,5);for(let i=0;i<8;i++){const a=i*Math.PI/4;star(Math.round(7*Math.cos(a)),Math.round(7*Math.sin(a)),1)}eyes();box(-2,2,5,2,ink);break
 case 27: pair(a=>{arm(3*a,0,7*a,-7);arm(2*a,0,6*a,6)});shell(0,0,4);eyes();box(-6,-5,13,2,cream);arm(0,-4,0,-8);box(-2,3,5,4,shade);break
 }
 return c
}
const cast=Array.from({length:28},(_,i)=>sprite(i))
const tau=Math.PI*2
export function actor(c,index,x,y,w,time,walk=true,flip=false){
 c.save()
 c.translate(Math.round(x),Math.round(y))
 if(flip)c.scale(-1,1)
 const stride=walk?Math.sin(time*.014+index):0
 c.rotate(.06*stride)
 c.drawImage(cast[index],-w/2,-w/2+Math.round(w*.05*stride),w,w)
 c.restore()
}
// Seven-pixel masks, one for each growth family in catalog order.
const seals=[
 '0000_0001_0011_0110_1100_0110_0011',
 '0001000_0110110_1000001_1001001_1000001_0110110_0001000',
 '0001000_0011100_0001000_1111111_0100010_1001001_1110111',
 '0000011_0000111_0011111_1111100_0001100_0111000_1100000',
 '0011100_0110110_0111110_0111110_1111111_0001000_1001001',
 '0001010_0010101_0101010_1010100_0101000_1010000_0100000',
 '0001111_0011110_0001111_0010101_0100000_1000000_0000000',
 '0011000_0001100_1100110_1110011_1100110_0001100_0011000',
 '0011100_1100011_1101011_1101011_0111110_0011100_0001000',
 '1100011_0110110_0011100_0001000_0011100_0110110_1000001',
 '0001000_0001000_1001001_0101010_0101010_0011100_0001000',
 '1111111_0000111_0001110_0011100_0111000_1110000_1111111',
 '1000000_0100000_0010011_0001010_0000110_0000010_0011111',
 '0001000_0111110_0101010_1110111_0101010_0111110_0001000',
 '0011010_0001101_0011110_0111111_0111111_0111111_0011110',
 '1100011_1100011_1001001_0101010_0011100_0001000_0011100',
 '0001000_1001001_0101010_1111111_0101010_1001001_0001000',
 '0000010_0000111_0001101_0011100_0001000_0010000_1100000',
 '0100010_0110110_0011100_1111111_0011100_0101010_1000001',
 '1111111_0101010_0101010_0000000_1111111_0101010_0101010',
 '0000100_0010100_0010110_0111110_1111011_1100011_0111110',
 '0011110_0100001_1001101_1010010_1000001_0100010_0011100',
 '0001100_0011000_0110000_0111110_0001100_0011000_0110000',
 '0011100_0100010_1001001_1011101_1001001_0100010_0011100',
 '1111111_1000001_1000001_1000001_0100010_0010100_0001000',
 '0010100_0111110_0011100_1011101_0101010_0011100_0001000',
 '0001000_0011100_0101010_0101010_1001001_1111111_0011100',
 '1111111_0100010_0010100_0001000_0010100_0100010_1111111',
 '0010101_0011010_0100100_1111000_1111000_1111000_0110000',
 '0010000_1001000_0100100_0010010_0100100_1001000_0010000',
 '0001000_0011100_0111110_1001001_0001000_0001000_0001000',
 '1100011_1111111_1011101_1011101_1111111_0111110_0011100',
 '0110110_1111111_1110111_1100011_0110110_0011100_0001000',
 '0001110_0000110_1100110_0001100_1111100_0111110_0000000',
 '0011100_0110110_0011100_0001000_1001001_1101011_0111110'
].map(pattern=>pattern.split('_'))

export function symbol(name){
 const c=document.createElement('canvas')
 c.width=c.height=24
 const g=c.getContext('2d')
 function draw(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h)}
 const colors=['#ffd573','#ff9941','#cb6133','#8fe8d3','#398ba2','#fffada','#142139','#ee5130']
 const rect=(a,b,w,h,k=0)=>draw(a,b,w,h,colors[k])
 const path=(list,k=0)=>{for(let i=0;i<list.length;i+=4)rect(...list.slice(i,i+4),k)}
 const anchor=()=>{
   path([10,2,4,3,8,4,2,4,14,4,2,4,10,7,4,2,11,9,2,12,5,11,14,2,2,14,4,4,18,14,4,4,5,17,4,3,15,17,4,3,8,19,8,3])
   rect(11,4,2,2,6);rect(9,19,6,1,5);rect(11,10,1,8,5)
 }
 switch(name){
 case 'start':case 'w0':anchor();break
 case 'w1':path([2,11,20,5,4,15,5,6,7,7,10,5,9,5,6,2,18,9,4,9]);rect(10,8,4,4,7);rect(11,8,2,3,5);rect(2,13,13,2,2);break
 case 'w2':path([10,3,4,3,8,6,8,2,6,8,12,8,4,16,16,3,10,19,4,2]);rect(6,12,12,3,2);rect(10,9,4,6,7);rect(11,10,2,3,5);break
 case 'shop':path([3,8,18,4,4,13,16,8],2);path([3,7,18,3,5,5,14,2,4,13,16,2,4,19,16,2,5,10,2,9,17,10,2,9]);rect(10,11,4,6,5);rect(11,13,2,2,6);break
 case 'help':path([7,3,10,3,5,5,4,4,15,5,4,6,12,10,6,3,10,12,4,4,10,18,4,4],5);break
 case 'history':path([4,3,15,17,2,17,16,4,17,5,4,16],2);path([4,3,14,15,2,17,14,3],5);for(let i=6;i<=14;i+=4)rect(6,i,8,2,4);rect(12,12,5,6,7);break
 case 'ranks':path([3,5,18,3,3,8,2,5,19,8,2,5,5,12,14,2,7,4,10,11,9,14,6,3,11,16,2,4,6,19,12,3]);rect(8,5,2,6,5);rect(13,9,3,6,1);break
 case 'account':path([8,3,8,10,6,5,12,6,5,14,14,7,3,17,18,5],3);rect(6,9,12,3,4);rect(5,18,14,3,4);rect(8,4,4,2,5);break
 case 'settings':for(let i=0;i<8;i++)rect(10+Math.round(8*Math.cos(i*tau/8)),10+Math.round(8*Math.sin(i*tau/8)),4,4,3)
   rect(6,6,12,12,3);rect(8,8,8,8,4);rect(10,10,4,4,6);break
 case 'ticket':rect(2,5,20,14,3);rect(4,7,16,10,4);rect(10,9,4,6,5);rect(8,11,8,2,5);break
 case 'gold':rect(6,2,12,20,2);rect(3,5,18,14,2);rect(3,4,17,12);rect(5,2,13,16);rect(8,6,7,8,1);rect(8,6,7,2,5);break
 case 'pause':rect(5,4,5,16,5);rect(14,4,5,16,5);break
 case 'back':for(let i=0;i<8;i++){rect(5+i,11-i,5,3,5);rect(5+i,11+i,5,3,5)}rect(8,11,13,3,5);break
 default:{
   const n=Number(name)
   const rows=seals[n]
   if(!rows)break
   rect(1,1,22,22,6)
   rect(2,2,20,20,4)
   rect(3,3,18,18,6)
   rows.forEach((row,y)=>Array.from(row).forEach((cell,x)=>{
     if(cell==='1'){
       const left=5+2*x,top=4+2*y
       rect(left,top+2,2,2,[2,4,7,1][Math.floor(n/10)])
       rect(left,top,2,2,y<2?5:[0,3,1,0][Math.floor(n/10)])
     }
   }))
 }
 }
 return c.toDataURL()
}
