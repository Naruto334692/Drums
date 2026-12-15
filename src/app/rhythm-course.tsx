import {useMemo,useState} from 'react';
import {useRouter} from 'expo-router';
import {TextInput,View} from 'react-native';
import {Btn,Card,ProgressBar,Screen,T} from '../components/ui';
import {LIB_FIRST,SECTIONS} from '../data/libsections';
import {useStore} from '../lib/store';
import {useTheme} from '../lib/theme';

export default function RhythmCourseScreen(){
  const c=useTheme();
  const router=useRouter();
  const {learned}=useStore();
  const [query,setQuery]=useState('');
  const rows=useMemo(()=>{
    let start=0;
    return SECTIONS.map((section,index)=>{
      const first=LIB_FIRST+start;
      let done=0;
      for(let id=first;id<first+section.count;id++)if(learned.has(id))done++;
      const row={...section,first,last:first+section.count-1,done,index};
      start+=section.count;
      return row;
    }).filter(row=>!query.trim()||row.label.toLowerCase().includes(query.trim().toLowerCase())||row.about.toLowerCase().includes(query.trim().toLowerCase()));
  },[learned,query]);
  const all=SECTIONS.reduce((sum,section)=>sum+section.count,0);
  let done=0;
  let offset=0;
  SECTIONS.forEach(section=>{
    for(let id=LIB_FIRST+offset;id<LIB_FIRST+offset+section.count;id++)if(learned.has(id))done++;
    offset+=section.count;
  });
  return <Screen>
    <View style={{gap:6}}>
      <T v="eyebrow">Ритм · 10 000 упражнений</T>
      <T v="h1" accessibilityRole="header">Чувство ритма</T>
      <T>Пошаговый тренажёр пульса, счёта, восьмых, шестнадцатых, триолей, синкоп, пауз, акцентов и заполнений. В каждом модуле можно сразу слушать ритм и заниматься под метроном.</T>
    </View>
    <Card style={{gap:8}}>
      <T v="h2">{done.toLocaleString('ru-RU')} / {all.toLocaleString('ru-RU')}</T>
      <ProgressBar value={done} total={all}/>
      <T v="small" muted>Прогресс берётся из отметок существующей библиотеки, повторная копия упражнений не создаётся.</T>
      <Btn kind="ink" label="Открыть первый ритм" onPress={()=>router.push('/rhythm/'+LIB_FIRST)}/>
    </Card>
    <TextInput value={query} onChangeText={setQuery} placeholder="Найти тему ритма"
      placeholderTextColor={c.muted} accessibilityLabel="Поиск раздела ритма"
      style={{borderWidth:1,borderColor:c.line,padding:12,color:c.fg,backgroundColor:c.surface,borderRadius:10}}/>
    <T v="eyebrow">Программа обучения</T>
    {rows.map(row=><Card key={row.key} style={{gap:8}}>
      <T v="h3">{row.index+1}. {row.label}</T>
      <T v="small" muted>{row.about}</T>
      <ProgressBar value={row.done} total={row.count}/>
      <T v="small" muted>{row.done.toLocaleString('ru-RU')} / {row.count.toLocaleString('ru-RU')} · №{row.first-LIB_FIRST+1}–{row.last-LIB_FIRST+1}</T>
      <Btn label="Начать упражнения раздела" onPress={()=>router.push('/rhythm/'+row.first)}/>
    </Card>)}
    {rows.length===0?<T muted>Разделов по этому запросу нет.</T>:null}
  </Screen>;
}
