import { Redirect } from 'expo-router';

// Любой неизвестный адрес (например, при открытии веб-версии с другого пути) ведёт на главный экран курса.
export default function NotFound() {
  return <Redirect href="/" />;
}
