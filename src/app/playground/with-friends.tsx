import { Redirect } from 'expo-router';

export default function WithFriendsScreen() {
  return <Redirect href={{ pathname: '/social', params: { section: 'gatherings', together: '1' } }} />;
}
