// Epson Smart Panel 5.5.0 extracted profiles. Coordinates are integer dots.
// Source: Epson_Offsets_5.5.0.zip / Epson_SmartPanel_5.5.0.json.
// Built-in tables, NOT connected-printer calibration or Epson Connect capabilities.
(function(root){
'use strict';
const g360=[[-36,-42,-36,-70,42,42,42,42],[-36,-42,-36,-70,70,42,70,283],[-36,-42,-36,-70,212,42,212,283],[-36,-42,-36,-70,134,42,134,283],[-48,-42,-48,-70,42,42,42,42],[-36,-42,-36,-70,141,141,141,141],[-36,-42,-36,-70,70,170,70,283],[-36,-42,-60,-70,42,42,42,42],[-36,-42,-34,-70,42,42,42,42],[-36,-42,-36,-70,42,42,98,283]];
const g300=[[-30,-35,-30,-59,35,35,35,35],[-30,-35,-30,-59,59,35,59,236],[-30,-35,-30,-59,177,35,177,236],[-30,-35,-30,-59,112,35,112,236],[-30,-35,-30,-59,35,35,35,236],[-30,-35,-30,-59,117,35,118,35],[-30,-35,-30,-59,59,141,59,236],[-30,-35,-100,-59,59,35,59,236],[-42,-35,-42,-59,35,35,35,35],[-42,-35,-18,-59,35,35,35,35],[-42,-35,-42,-70,35,35,35,35],[-30,-35,-30,-59,35,35,83,236]];
const rows=`0,A4,2976,4209,0,2480,3507,0
1,LETTER,3060,3960,0,2550,3300,0
2,LEGAL,3060,5040,0,2550,4200,0
3,A5,2098,2976,0,1748,2480,0
4,A6,1488,2098,0,1240,1748,0
5,B5,2580,3643,0,2149,3035,0
6,EXECUTIVE,2611,3780,0,2175,3150,0
7,HALFLETTER,1980,3060,0,1650,2550,0
8,PANORAMIC,2976,8419,0,2480,7015,0
9,TRIM_4X6,1610,2330,0,1334,1937,0
10,4X6,1440,2160,0,1200,1800,0
11,5X8,1800,2880,0,1500,2400,0
12,8X10,2880,3600,0,2400,3000,0
13,10X15,1417,2125,0,1181,1171,0
14,200X300,3061,4790,0,2362,3543,0
15,L,1261,1800,0,1051,1500,0
16,POSTCARD,1417,2098,0,1181,1748,0
17,DBLPOSTCARD,2835,2098,0,2362,1748,0
18,ENV_10_L,3420,1485,0,2850,1238,0
19,ENV_C6_L,2296,1616,0,1913,1346,0
20,ENV_DL_L,3118,1559,0,2598,1299,0
21,NEWEVN_L,3118,1871,0,2598,1535,0
22,CHOKEI_3,1701,3331,1,1417,2775,1
23,CHOKEI_4,1276,2906,1,1063,2421,1
24,YOKEI_1,1701,2494,1,1417,2078,1
25,YOKEI_2,1616,2296,1,1346,1913,1
26,YOKEI_3,1389,2098,1,1157,1748,1
27,YOKEI_4,1488,3331,1,1240,2775,1
28,2L,1800,2522,0,1500,2102,0
29,ENV_10_P,1485,3420,1,1238,2850,1
30,ENV_C6_P,1616,2296,1,1346,1913,1
31,ENV_DL_P,1559,3118,1,1299,2598,1
32,NEWENV_P,1871,3118,1,1535,2598,1
33,MEISHI,1261,779,0,1051,650,0
34,BUZCARD_89X50,1261,709,0,1051,590,0
35,CARD_54X86,765,1219,0,637,1015,0
36,BUZCARD_55X91,780,1290,0,650,1074,0
37,ALBUM_L,1800,2607,0,1500,2173,0
38,ALBUM_A5,2976,4294,0,2480,3578,0
39,PALBUM_L_L,1800,1260,0,1500,1051,0
40,PALBUM_2L,1800,2521,0,1500,2102,0
41,PALBUM_A5_L,2976,2101,0,2480,1748,0
42,PALBUM_A4,2976,4203,0,2480,3507,0
43,HIVISION,1440,2560,0,1200,2133,0
44,KAKU_2,3401,4705,2,2834,3921,2
45,ENV_C4_P,3245,4592,3,2704,3826,3
46,B6,1814,2580,4,1511,2149,4
47,KAKU_20,3245,4592,3,2704,3826,3
48,A5_24HOLE,2098,2976,5,1748,2480,5
52,CHOKEI_40,1276,3189,6,1062,2657,6
53,QUADRAPLEPOSTCARD,2835,4195,0,2362,3496,0
54,YOKEI_0,1701,3331,1,1417,2775,7
56,ENV_C5_P,2296,3246,1,1913,2704,1
57,YOKEI_6,1389,2693,1,1157,2244,1
58,MEXICO_OFICIO,3060,4825,0,2550,4020,0
59,OFICIO9,3046,4465,0,2538,3720,0
60,INDIAN_LEGAL,3047,4890,0,2539,4074,0
61,A3NOBI,4663,6846,4,3885,5704,8
62,A3,4209,5953,4,3507,4960,8
63,B4,3643,5159,4,3035,4299,8
64,USB,3960,6120,4,3300,5100,8
65,11X14,3960,5040,4,3300,4200,8
66,B3,5159,7299,4,4299,6082,8
67,A2,5953,8419,4,4960,7015,8
68,USC,6120,7920,4,5100,6600,8
69,10X12,3600,4320,4,3000,3600,8
70,12X12,4320,4320,4,3600,3600,8
71,SP1,2976,3827,0,2480,3188,0
72,SP2,2976,2112,0,2480,1759,0
73,SP3,1417,2409,0,1181,2007,0
74,SP4,1843,2580,0,1535,2149,0
75,SP5,2721,1871,0,2267,1559,0
76,16K,2764,3827,0,2303,3188,0
77,8K,3827,5528,0,3188,4606,0
84,SRA3,4535,6378,0,3779,5314,0
85,12X18,4320,6480,7,3600,5400,9
86,8_5X13,3060,4680,0,2550,3900,9
87,SQUARE_8_27,2976,2976,0,2480,2480,0
88,SQUARE_5,1800,1800,0,1500,1500,0
104,8X10_5,2880,3780,0,2400,3150,0
106,8_27X13,2976,4678,0,2480,3898,0
111,ENV_B5_P,2494,3543,1,2078,2953,1
113,BANNER,4209,12756,0,3507,10629,0
116,SQUARE_3_5,1260,1260,0,1050,1050,0
117,8X12,2880,4320,0,2400,3600,0
118,SQUARE_6,2160,2160,0,1800,1800,0
119,4X8,1440,2880,0,1200,2400,0
120,7X10,2522,3600,8,2100,3000,0
121,3_5X2,1261,720,0,1050,600,0
122,6X2,2160,720,0,1800,600,0
123,8X5,2880,1800,0,2400,1500,0
124,6X4,2160,1440,0,1800,1200,0
125,8X4,2880,1440,0,2400,1200,0
128,HALFCUT,5040,6120,0,4200,5100,0
129,16X20,5760,7200,0,4800,6000,0
141,17X24,6120,8646,4,5100,7204,8
150,30X40CM,4252,5669,4,3543,4724,10
151,40X60CM,5669,8504,4,4724,7086,10
153,ARCH_A,3240,4320,4,2700,3600,10
154,ARCH_B,4320,6480,4,3600,5400,10
157,A3WNOBI,4663,7923,4,3885,6602,8
186,KAKU_3,3061,3925,9,2551,3271,11
187,L_HALF_L,1261,900,0,1051,750,0
188,3_5X2_8,1261,992,0,1051,826,0
189,4X4,1446,1446,0,1204,1204,0
190,6X8,2154,2877,0,1795,2397,0
191,6X12,2154,4323,0,1795,3602,0
192,6X16,2154,5754,0,1795,4795,0
193,6X24,2154,8646,0,1795,7204,0
194,8_3X4_1,2976,1488,0,2480,1240,0`.split('\n').map(line=>line.split(','));
const dpis=[300,360,600,720],dpiCodes={300:8,360:1,600:16,720:2};
function rotate(a,turn){if(turn===0)return a.slice();if(turn===90)return [a[3],a[0],a[1],a[2]];if(turn===180)return [a[2],a[3],a[0],a[1]];if(turn===270)return [a[1],a[2],a[3],a[0]];throw Error('Недопустимый поворот')}
function get(id,dpi=360,turn=0){
 if(!dpis.includes(dpi))throw Error('Неизвестная сетка Epson');
 const row=rows.find(r=>Number(r[0])===Number(id));if(!row)return null;
 const base=dpi%300===0?300:360,m=dpi/base,j=base===300?5:2;
 let size=[Number(row[j])*m,Number(row[j+1])*m],marg=(base===300?g300:g360)[Number(row[j+2])].map(x=>x*m);
 if(dpi===600&&Number(id)===48)marg[4]=235;
 if(turn%180)size.reverse();
 const signed=rotate(marg.slice(0,4),turn),bordered=rotate(marg.slice(4),turn),bleed=signed.map(x=>-x*25.4/dpi);
 return {id:Number(id),name:row[1],dpi,turn,paperDots:size,signed,bordered,bleed,center:[(bleed[2]-bleed[0])/2,(bleed[3]-bleed[1])/2],paperMm:size.map(x=>x*25.4/dpi),expandedDots:[size[0]-signed[0]-signed[2],size[1]-signed[1]-signed[3]]};
}
function all(){return dpis.flatMap(dpi=>rows.map(r=>get(r[0],dpi)))}
function checksum(){let h=2166136261;const s=JSON.stringify(all().map(p=>[p.dpi,p.id,...p.paperDots,...p.signed,...p.bordered]));for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)>>>0;return h}
const expected=3647722457;
if(rows.length!==110||checksum()!==expected)throw Error('Таблица Epson не прошла контрольную сумму');
function forSheet(r,dpi,turn){
 const formats={A3:[62,297,420],A4:[0,210,297],A5:[3,148,210],'10×15':[13,100,150]};
 const f=formats[r?.sheet];if(!f||r.perSheet!==1)return null;
 const W=r.width*10,H=r.height*10;if(Math.abs(Math.min(W,H)-f[1])>.01||Math.abs(Math.max(W,H)-f[2])>.01)return null;
 const q=get(f[0],dpi,turn);
 // Preserve anomalous source records in the reference but never apply them.
 if(Math.abs(q.paperMm[0]-W)>1||Math.abs(q.paperMm[1]-H)>1)return null;
 return q;
}
function inverse(w,h,W,H,q){
 const [L,T,R,B]=q.bleed,ew=W+L+R,eh=H+T+B,k=Math.max(ew/W,eh/H);
 if(!(k>=1&&L>=0&&T>=0&&R>=0&&B>=0))throw Error('Нет безопасной модели компенсации');
 const iw=Math.min(w,Math.max(1,Math.round(w/k))),ih=Math.min(h,Math.max(1,Math.round(h/k)));
 const x=Math.max(0,Math.min(w-iw,Math.round(w*(L+(W*k-ew)/2)/(W*k)))),y=Math.max(0,Math.min(h-ih,Math.round(h*(T+(H*k-eh)/2)/(H*k))));
 return {mm:Math.max(L,T,R,B),x,y,iw,ih,right:w-x-iw,bottom:h-y-ih};
}
// DAT uses LE int32, mode records ordered top,left,bottom,right.
function parseDat(buffer){
 const d=new DataView(buffer);let at=0;function read(){if(at+4>d.byteLength)throw Error('Неполный area_info.dat');const v=d.getInt32(at,true);at+=4;return v}
 const n=read();if(n<1||n>1000)throw Error('Некорректное число форматов');
 const entries=[],ids=new Set();for(let i=0;i<n;i++){const id=read(),w=read(),h=read(),m=read();if(id<0||id>65535||ids.has(id)||w<1||h<1||w>1000000||h>1000000||m<1||m>16)throw Error('Некорректная запись DAT');ids.add(id);const modes=[];for(let j=0;j<m;j++){const mode=read(),t=read(),l=read(),b=read(),r=read();if(modes.some(x=>x.mode===mode)||Math.max(...[t,l,b,r].map(Math.abs))>1000000)throw Error('Некорректный режим DAT');modes.push({mode,signed:[l,t,r,b]})}entries.push({id,paperDots:[w,h],modes})}if(at!==d.byteLength)throw Error('Лишние данные DAT');return entries;
}
const ipp={source:'PrintDesk 0.1.3, 2027-01-02; Validate-Job only',media:['iso_a4_210x297mm','na_index-4x6_4x6in','na_5x7_5x7in','na_govt-letter_8x10in','om_hivision_101.6x180.6mm','iso_a5_148x210mm','iso_a6_105x148mm','na_letter_8.5x11in','na_legal_8.5x14in','oe_photo-l_3.5x5in','jpn_hagaki_100x148mm','jis_b5_182x257mm','na_number-10_4.125x9.5in','iso_c6_114x162mm','iso_dl_110x220mm','na_index-5x8_5x8in','na_foolscap_8.5x13in','om_16k_195x270mm','disc_12cm_18x120mm','jis_b6_128x182mm','na_super-b_13x19in','om_8k_270x390mm','iso_a3_297x420mm','jis_b4_257x364mm','iso_c4_229x324mm','om_indian-legal_215x345mm','custom_min_54x86mm','custom_max_329x2000mm'],resolution:[[360,360],[720,720],[5760,1440],[1440,720]],quality:[4,5],types:['stationery','photographic-high-gloss','photographic','photographic-semi-gloss','photographic-glossy','photographic-matte','com.epson-velvet-fine-art','stationery-coated','labels','envelope','stationery-letterhead','stationery-lightweight','com.epson-thickpaper1','com.epson-thickpaper2','disc'],sources:['auto','main','photo','rear','manual','disc'],scaling:['auto','auto-fit','fill','fit','none'],marginHundredths:{top:[0,300],left:[0,300,356],right:[0,300,356],bottom:[0,300]},defaultMargin:300,format:'image/jpeg',orientationTests:{combos:[['',''],['photographic-glossy','rear'],['photographic-glossy','main'],['stationery','rear']],portrait:{size:[14800,21000],default:'0x0000',margin300:'0x0000',margin0:'0x040E'},swapped:{size:[21000,14800],default:'0x0000',margin300:'0x0000',margin0:'0x0000'},orientationRequested:{size:[14800,21000],status:'0x040B'},physicalPrint:false}};
root.epsonPaperRules={get,all,checksum,expected,forSheet,inverse,parseDat,dpis,dpiCodes,ipp};
if(typeof module!=='undefined')module.exports=root.epsonPaperRules;
})(typeof window!=='undefined'?window:globalThis);
