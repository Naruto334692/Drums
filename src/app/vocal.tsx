import {useMemo,useState} from 'react';
import {useRouter} from 'expo-router';
import {TextInput,View} from 'react-native';
import {Btn,Card,ProgressBar,Screen,T} from '../components/ui';
import {VOCAL_LESSON_COUNT,VOCAL_MODULES,vocalModuleRange} from '../data/vocal';
import {useCourseProgress} from '../lib/lessonProgress';
import {useTheme} from '../lib/theme';

export default function VocalScreen(){
  const c=useTheme();
  const router=useRouter();
  const {learned,ready}=useCourseProgress('vocal');
  const [query,setQuery]=useState('');
  const totalDone=learned.size;
  let nextId=1;
  while(nextId<=VOCAL_LESSON_COUNT&&learned.has(nextId))nextId++;
  if(nextId>VOCAL_LESSON_COUNT)nextId=1;
  const result=useMemo(()=>{
    const text=query.trim();
    const n=Number(text);
    return /^\d+$/.test(text)&&n>=1&&n<=VOCAL_LESSON_COUNT?n:null;
  },[query]);
  return <Screen>
    <View style={{gap:6}}>
      <T v="eyebrow">MUSIC MASTER AI · Вокальная школа</T>
      <T v="h1" accessibilityRole="header">Постановка голоса</T>
      <T>Пошаговое обучение вокалу: дыхание, распевка, интонация, резонанс, дикция, регистры, фразировка и студийная запись.</T>
    </View>
    <Card style={{gap:10}}>
      <T v="eyebrow">Твоя программа</T>
      <T v="h2">{totalDone.toLocaleString('ru-RU')} / {VOCAL_LESSON_COUNT.toLocaleString('ru-RU')}</T>
      <ProgressBar value={totalDone} total={VOCAL_LESSON_COUNT}/>
      <T v="small" muted>{ready?'Прогресс сохраняется на этом устройстве.':'Загружаю прогресс…'}</T>
      <Btn kind="ink" label={learned.size>=VOCAL_LESSON_COUNT?'Повторить первый урок':'Продолжить обучение · урок №'+nextId}
        onPress={()=>router.push('/vocal/'+nextId)}/>
    </Card>
    <Card style={{gap:8}}>
      <T v="h3">Открыть урок по номеру</T>
      <TextInput value={query} onChangeText={setQuery} keyboardType="number-pad"
        placeholder="Номер от 1 до 10 000" placeholderTextColor={c.muted}
        accessibilityLabel="Номер вокального урока"
        style={{borderWidth:1,borderColor:c.line,padding:12,color:c.fg,backgroundColor:c.surface,borderRadius:10}}/>
      <Btn label="Перейти к уроку" disabled={!result}
        onPress={()=>result&&router.push('/vocal/'+result)}/>
    </Card>
    <T v="eyebrow">10 ступеней обучения · 1 000 уроков в каждой</T>
    {VOCAL_MODULES.map(module=>{
      const range=vocalModuleRange(module.id)!;
      let done=0;
      for(let id=range.start;id<=range.end;id++)if(learned.has(id))done++;
      let first=range.start;
      while(first<=range.end&&learned.has(first))first++;
      if(first>range.end)first=range.start;
      return <Card key={module.id} onPress={()=>router.push('/vocal/'+first)}
        accessibilityLabel={module.title+', '+done+' из 1000 уроков'} style={{gap:8}}>
        <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
          <T v="h2" muted>{String(module.id).padStart(2,'0')}</T>
          <View style={{flex:1,gap:3}}>
            <T v="h3">{module.title}</T>
            <T v="small" muted>{module.description}</T>
          </View>
        </View>
        <ProgressBar value={done} total={1000}/>
        <T v="small" muted>{done.toLocaleString('ru-RU')} / 1 000 · уроки {range.start.toLocaleString('ru-RU')}–{range.end.toLocaleString('ru-RU')}</T>
      </Card>;
    })}
    <T v="small" muted>Уроки формируются из структурированных вокальных упражнений с постепенным уровнем сложности. Это не 10 000 заранее записанных видео. Для безопасного освоения техники сложные навыки стоит проверять с педагогом.</T>
  </Screen>;
}
