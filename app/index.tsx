import { Redirect } from 'expo-router';
import { useAuth } from '../hooks/useAuth';
import { signedInLanding } from '../utils/moduleAccess';

export default function Index() {
  const { currentUser, authIsBootstrapping } = useAuth();

  if (authIsBootstrapping) return null;

  return <Redirect href={currentUser ? signedInLanding(currentUser) : '/login'} />;
}
