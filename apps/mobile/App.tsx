import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';

const APP_URL = 'https://billingsoftware-60091650180.development.catalystserverless.in/app/index.html';

export default function App() {
  const webViewRef = useRef<WebView | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <StatusBar style="dark" backgroundColor="#ffffff" />
        {hasError ? (
          <View style={styles.offlineBox}>
            <Text style={styles.title}>Smart Retail OS</Text>
            <Text style={styles.subtitle}>
              Unable to connect to cloud server. Check mobile data or Wi-Fi and retry.
            </Text>
            <Pressable
              style={styles.retryBtn}
              onPress={() => {
                setHasError(false);
                webViewRef.current?.reload();
              }}
            >
              <Text style={styles.retryText}>Retry Connection</Text>
            </Pressable>
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            source={{ uri: APP_URL }}
            style={styles.webview}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            startInLoadingState
            allowsBackForwardNavigationGestures
            onNavigationStateChange={(nav) => setCanGoBack(nav.canGoBack)}
            onError={() => setHasError(true)}
            renderLoading={() => (
              <View style={styles.loader}>
                <ActivityIndicator size="large" color="#4338ca" />
                <Text style={styles.loaderText}>Loading Smart Retail OS...</Text>
              </View>
            )}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  webview: { flex: 1 },
  loader: {
    position: 'absolute',
    inset: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  loaderText: { marginTop: 10, fontSize: 13, color: '#475569' },
  offlineBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#f8fafc',
  },
  title: { fontSize: 22, fontWeight: '700', color: '#4338ca', marginBottom: 8 },
  subtitle: { fontSize: 14, color: '#475569', textAlign: 'center', marginBottom: 20 },
  retryBtn: { backgroundColor: '#4338ca', borderRadius: 10, paddingHorizontal: 20, paddingVertical: 12 },
  retryText: { color: '#ffffff', fontWeight: '600', fontSize: 14 },
});
