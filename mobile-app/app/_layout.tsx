import * as LocalAuthentication from 'expo-local-authentication';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import 'react-native-reanimated';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);
  const didRun = useRef(false);

  useEffect(() => {
    if (didRun.current) return;
    didRun.current = true;
    console.log('App mounted — starting biometric auth');
    runAuth();
  }, []);

  async function runAuth() {
    setFailed(false);
    setChecking(true);

    try {
      const hardwareAvailable = await LocalAuthentication.hasHardwareAsync();
      console.log('Hardware available:', hardwareAvailable);

      if (!hardwareAvailable) {
        Alert.alert('Notice', 'Biometric authentication not available on this device.');
        setIsAuthenticated(true);
        setChecking(false);
        return;
      }

      const enrolled = await LocalAuthentication.isEnrolledAsync();
      console.log('Biometric enrolled:', enrolled);

      if (!enrolled) {
        Alert.alert('Notice', 'No biometrics enrolled on this device.');
        setIsAuthenticated(true);
        setChecking(false);
        return;
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Authenticate to continue',
        fallbackLabel: 'Use Passcode',
        disableDeviceFallback: false,
      });
      console.log('Authentication result:', result);

      if (result.success) {
        setIsAuthenticated(true);
      } else {
        setFailed(true);
      }
    } catch (err) {
      console.log('Authentication error:', err);
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <View style={styles.container}>
        <StatusBar style="light" />
        <Text style={styles.lock}>🔒</Text>
        <Text style={styles.title}>Workforce App</Text>
        <Text style={styles.subtitle}>
          {checking
            ? 'Verifying identity...'
            : failed
              ? 'Authentication failed'
              : 'Authenticate to continue'}
        </Text>
        {!checking && (
          <TouchableOpacity style={styles.retryBtn} onPress={runAuth}>
            <Text style={styles.retryText}>Unlock</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1a1a2e',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  lock: {
    fontSize: 64,
    marginBottom: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#aaa',
    textAlign: 'center',
    marginBottom: 32,
  },
  retryBtn: {
    backgroundColor: '#25d366',
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 28,
  },
  retryText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
});
