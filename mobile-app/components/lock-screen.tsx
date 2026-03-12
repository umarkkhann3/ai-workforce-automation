import * as LocalAuthentication from 'expo-local-authentication';
import { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Props = {
  onAuthenticated: () => void;
};

export function LockScreen({ onAuthenticated }: Props) {
  const [status, setStatus] = useState('Checking biometrics...');

  async function authenticate() {
    setStatus('Authenticating...');

    const compatible = await LocalAuthentication.hasHardwareAsync();
    if (!compatible) {
      Alert.alert('Notice', 'Biometric authentication not available on this device.');
      onAuthenticated();
      return;
    }

    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!enrolled) {
      Alert.alert('Notice', 'No biometrics enrolled. Please set up fingerprint or face unlock in device settings.');
      onAuthenticated();
      return;
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Authenticate to continue',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
      fallbackLabel: 'Use passcode',
    });

    if (result.success) {
      onAuthenticated();
    } else {
      setStatus('Authentication failed. Tap to retry.');
    }
  }

  useEffect(() => {
    authenticate();
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        <Text style={styles.icon}>{Platform.OS === 'ios' ? '🔒' : '🔒'}</Text>
      </View>
      <Text style={styles.title}>Workforce App</Text>
      <Text style={styles.subtitle}>{status}</Text>
      <TouchableOpacity style={styles.retryBtn} onPress={authenticate}>
        <Text style={styles.retryText}>Retry</Text>
      </TouchableOpacity>
    </View>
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
  iconWrap: {
    marginBottom: 24,
  },
  icon: {
    fontSize: 64,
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
