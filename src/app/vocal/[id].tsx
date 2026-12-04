import {useLocalSearchParams,useRouter,Stack} from 'expo-router';
import {View} from 'react-native';
import {Btn,Card,ProgressBar,Screen,T} from '../../components/ui';
import {getVocalLesson,VOCAL_LESSON_COUNT,vocalModuleRange} from '../../data/vocal';
import {useCourseProgress} from '../../lib/lessonProgress';
import {useTheme} from '../../lib/theme';

export default function VocalLessonScreen(){
  const params=useLocalSearchParams<{id:string}>();
  const router=useRouter();
  const c=useTheme();
  const id=Number(params.id);
  const lesson=getVocalLesson(id);
  const {learned,toggle}=useCourseProgress('vocal');
  if(!lesson)return <Screen><T>Урок не найден. Выбери номер от 1 до 10 000.</T><Btn label="К курсу вокала" onPress={()=>router.replace('/vocal')}/></Screen>;
  const done=learned.has(id);
  const range=vocalModuleRange(lesson.moduleId)!;
  let moduleDone=0;
  for(let n=range.start;n<=range.end;n++)if(learned.has(n))moduleDone++;
  return <Screen>
    <Stack.Screen options={{title:'Вокал · урок №'+id}}/>
    <View style={{gap:5}}>
      <T v="eyebrow">Модуль {lesson.moduleId} · {lesson.moduleTitle}</T>
      <T v="h2" accessibilityRole="header">{lesson.title}</T>
      <T v="small" muted>{'Урок '+id.toLocaleString('ru-RU')+' из '+VOCAL_LESSON_COUNT.toLocaleString('ru-RU')+' · уровень '+lesson.level+'/5 · примерно '+lesson.durationMinutes+' мин.'}</T>
    </View>
    <Card style={{gap:7}}>
      <T v="eyebrow">Цель</T><T>{lesson.goal}</T>
      <ProgressBar value={moduleDone} total={1000}/>
      <T v="small" muted>{'Модуль: '+moduleDone+' / 1 000 отмечено'}</T>
    </Card>
    <Card style={{gap:7}}><T v="eyebrow">Разминка</T><T>{lesson.warmup}</T></Card>
    <Card style={{gap:7}}><T v="eyebrow">Основное упражнение</T><T>{lesson.exercise}</T></Card>
    <Card style={{gap:9}}>
      <T v="eyebrow">Выполняй по шагам</T>
      {lesson.steps.map((step,index)=><View key={index} style={{flexDirection:'row',gap:10}}>
        <T v="h3" style={{color:c.accent,width:22}}>{index+1}.</T><View style={{flex:1}}><T>{step}</T></View>
      </View>)}
    </Card>
    <Card style={{gap:7}}><T v="eyebrow">Самопроверка</T><T>{lesson.selfCheck}</T></Card>
    <Card style={{gap:7,borderLeftWidth:3,borderLeftColor:c.danger}}>
      <T v="eyebrow" style={{color:c.danger}}>Бережная техника</T><T v="small">{lesson.safeNote}</T>
    </Card>
    <Btn kind="ink" label={done?'Отметить как невыученный':'Отметить урок выполненным'} onPress={()=>toggle(id)}/>
    <View style={{flexDirection:'row',gap:8}}>
      <Btn style={{flex:1}} label="К курсу" onPress={()=>router.replace('/vocal')}/>
      <Btn style={{flex:1}} label={id<VOCAL_LESSON_COUNT?'Следующий':'Начало'} onPress={()=>router.replace('/vocal/'+(id<VOCAL_LESSON_COUNT?id+1:1))}/>
    </View>
  </Screen>;
}
