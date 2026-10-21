// src/screens/common/UdyogiBotScreen.js
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, StatusBar, Animated, Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import { askUdyogiBot } from '../../services/chatbotService';
import { useLanguage } from '../../context/LanguageContext';

const LANGS = [
  { code: 'en', label: 'English', tts: 'en-IN', hello: 'Hi! I am Udyogi Assistant. Ask me anything about the app.' },
  { code: 'hi', label: 'हिन्दी', tts: 'hi-IN', hello: 'नमस्ते! मैं उद्योगी असिस्टेंट हूँ। ऐप के बारे में कुछ भी पूछिए।' },
  { code: 'kn', label: 'ಕನ್ನಡ', tts: 'kn-IN', hello: 'ನಮಸ್ಕಾರ! ನಾನು ಉದ್ಯೋಗಿ ಸಹಾಯಕ. ಆ್ಯಪ್ ಬಗ್ಗೆ ಏನು ಬೇಕಾದರೂ ಕೇಳಿ.' },
  { code: 'te', label: 'తెలుగు', tts: 'te-IN', hello: 'నమస్కారం! నేను ఉద్యోగి అసిస్టెంట్. యాప్ గురించి ఏదైనా అడగండి.' },
  { code: 'ta', label: 'தமிழ்', tts: 'ta-IN', hello: 'வணக்கம்! நான் உத்யோகி உதவியாளர். ஆப் பற்றி எதையும் கேளுங்கள்.' },
  { code: 'mr', label: 'मराठी', tts: 'mr-IN', hello: 'नमस्कार! मी उद्योगी असिस्टंट आहे. अॅपबद्दल काहीही विचारा.' },
];

const SUGGESTIONS = {
  en: ['How do I post a job?', 'How do I apply for a job?', 'How does payment work?', 'How do I track a worker?'],
  hi: ['नौकरी कैसे पोस्ट करें?', 'नौकरी के लिए आवेदन कैसे करें?', 'भुगतान कैसे होता है?', 'वर्कर को कैसे ट्रैक करें?'],
};

const C = {
  primary: '#1a56db',
  primaryDark: '#1646b8',
  bg: '#F3F5FA',
  white: '#FFFFFF',
  text: '#111827',
  sub: '#6B7280',
  border: '#E5E7EB',
  green: '#22C55E',
  errBg: '#FEF2F2',
  errBorder: '#FECACA',
  errText: '#B91C1C',
};

const timeStr = (ts) => {
  const d = new Date(ts);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
};

const friendlyError = (e) => {
  const code = e?.code || '';
  let msg = 'Sorry, I could not reply right now. Please try again.';
  if (code.includes('not-found')) msg = 'The assistant is not available yet. Please try again later.';
  else if (code.includes('unavailable') || /network/i.test(e?.message || '')) msg = 'No internet connection. Please check your network and try again.';
  else if (code.includes('deadline')) msg = 'That took too long. Please try again.';
  return __DEV__ ? `${msg}\n\n[debug: ${code || 'no-code'} - ${e?.message || ''}]` : msg;
};

function TypingDots() {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const loops = dots.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.3, duration: 320, useNativeDriver: true }),
          Animated.delay(320 - i * 160 > 0 ? 320 - i * 160 : 0),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);
  return (
    <View style={styles.typingRow}>
      {dots.map((v, i) => (
        <Animated.View key={i} style={[styles.typingDot, { opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0.3, 1], outputRange: [0.8, 1.15] }) }] }]} />
      ))}
    </View>
  );
}

export default function UdyogiBotScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { locale } = useLanguage();
  const initial = LANGS.find((l) => l.code === locale) || LANGS[0];

  const [lang, setLang] = useState(initial);
  const [messages, setMessages] = useState([{ id: 'hello', role: 'assistant', content: initial.hello, ts: Date.now() }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [speakingId, setSpeakingId] = useState(null);
  const [kbVisible, setKbVisible] = useState(false);
  const listRef = useRef(null);
  const lastTextRef = useRef('');

  useEffect(() => () => { Speech.stop(); }, []);

  // Track keyboard so the input bar only adds the bottom safe-area when the keyboard is closed
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEvt, () => {
      setKbVisible(true);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    });
    const h = Keyboard.addListener(hideEvt, () => setKbVisible(false));
    return () => { s.remove(); h.remove(); };
  }, []);

  const scrollEnd = useCallback(() => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }, []);

  const speak = useCallback((id, text, l = lang) => {
    Speech.stop();
    setSpeakingId(id);
    Speech.speak(text, {
      language: l.tts,
      rate: 0.95,
      onDone: () => setSpeakingId(null),
      onStopped: () => setSpeakingId(null),
      onError: () => setSpeakingId(null),
    });
  }, [lang]);

  const stopSpeaking = () => { Speech.stop(); setSpeakingId(null); };

  const changeLang = (l) => {
    stopSpeaking();
    setLang(l);
    setMessages([{ id: 'hello-' + l.code, role: 'assistant', content: l.hello, ts: Date.now() }]);
  };

  const sendText = async (raw, { retry = false } = {}) => {
    const text = (raw || '').trim();
    if (!text || loading) return;
    stopSpeaking();
    lastTextRef.current = text;

    // On retry, drop the previous error bubble and don't duplicate the user message
    let base = messages.filter((m) => !m.isError);
    let next = base;
    if (!retry) {
      next = [...base, { id: 'u' + Date.now(), role: 'user', content: text, ts: Date.now() }];
    }
    setMessages(next);
    setInput('');
    setLoading(true);
    scrollEnd();

    try {
      const history = next
        .filter((m) => !m.id.startsWith('hello'))
        .map(({ role, content }) => ({ role, content }));
      const reply = await askUdyogiBot(history, lang.code);
      const botMsg = { id: 'b' + Date.now(), role: 'assistant', content: reply, ts: Date.now() };
      setMessages((p) => [...p, botMsg]);
      if (voiceOn) speak(botMsg.id, reply);
    } catch (e) {
      setMessages((p) => [...p, { id: 'e' + Date.now(), role: 'assistant', content: friendlyError(e), ts: Date.now(), isError: true }]);
    } finally {
      setLoading(false);
    }
  };

  const showSuggestions = messages.length === 1 && !loading;
  const suggestions = SUGGESTIONS[lang.code] || SUGGESTIONS.en;
  const canSend = input.trim().length > 0 && !loading;

  const renderItem = ({ item }) => {
    const mine = item.role === 'user';
    return (
      <View style={[styles.row, mine && styles.rowMine]}>
        {!mine && (
          <View style={styles.miniAvatar}><Text style={{ fontSize: 14 }}>🤖</Text></View>
        )}
        <View style={{ maxWidth: '80%' }}>
          <View style={[styles.bubble, mine ? styles.me : styles.bot, item.isError && styles.errBubble]}>
            <Text style={[styles.msg, mine && { color: '#fff' }, item.isError && { color: C.errText }]}>{item.content}</Text>
            {!mine && !item.isError && (
              <TouchableOpacity
                onPress={() => (speakingId === item.id ? stopSpeaking() : speak(item.id, item.content))}
                style={[styles.speakBtn, speakingId === item.id && styles.speakBtnOn]}
              >
                <Text style={[styles.speakTxt, speakingId === item.id && { color: '#fff' }]}>
                  {speakingId === item.id ? '⏹  Stop' : '🔊  Listen'}
                </Text>
              </TouchableOpacity>
            )}
            {item.isError && (
              <TouchableOpacity onPress={() => sendText(lastTextRef.current, { retry: true })} style={styles.retryBtn}>
                <Text style={styles.retryTxt}>↻  Try again</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={[styles.time, mine && { textAlign: 'right' }]}>{timeStr(item.ts)}</Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"   // 'padding' on BOTH platforms - fixes the keyboard covering the input on Android
      keyboardVerticalOffset={0}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.primary} translucent />

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.iconTxt}>‹</Text>
        </TouchableOpacity>

        <View style={styles.headerAvatar}>
          <Text style={{ fontSize: 22 }}>🤖</Text>
          <View style={styles.onlineDot} />
        </View>

        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.title} numberOfLines={1}>Udyogi Assistant</Text>
          <Text style={styles.subtitle} numberOfLines={1}>Online • replies in {lang.label}</Text>
        </View>

        <TouchableOpacity
          onPress={() => { if (voiceOn) stopSpeaking(); setVoiceOn(!voiceOn); }}
          style={styles.iconBtn}
        >
          <Text style={{ fontSize: 18 }}>{voiceOn ? '🔊' : '🔇'}</Text>
        </TouchableOpacity>
      </View>

      {/* Language chips */}
      <View style={styles.langWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.langBar} keyboardShouldPersistTaps="handled">
          {LANGS.map((l) => {
            const on = lang.code === l.code;
            return (
              <TouchableOpacity key={l.code} onPress={() => changeLang(l)} style={[styles.chip, on && styles.chipOn]}>
                <Text style={[styles.chipTxt, on && { color: '#fff' }]}>{l.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Messages */}
      <FlatList
        ref={listRef}
        style={{ flex: 1 }}
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        onContentSizeChange={scrollEnd}
        ListFooterComponent={
          <View>
            {showSuggestions && (
              <View style={styles.suggestWrap}>
                <Text style={styles.suggestLabel}>Try asking</Text>
                <View style={styles.suggestRow}>
                  {suggestions.map((s) => (
                    <TouchableOpacity key={s} style={styles.suggestChip} onPress={() => sendText(s)}>
                      <Text style={styles.suggestTxt}>{s}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
            {loading && (
              <View style={styles.row}>
                <View style={styles.miniAvatar}><Text style={{ fontSize: 14 }}>🤖</Text></View>
                <View style={[styles.bubble, styles.bot]}><TypingDots /></View>
              </View>
            )}
          </View>
        }
      />

      {/* Input bar */}
      <View style={[styles.inputBar, { paddingBottom: kbVisible ? 8 : Math.max(insets.bottom, 8) }]}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Ask about Udyogi..."
          placeholderTextColor="#9CA3AF"
          multiline
          maxLength={500}
          selectionColor={C.primary}
          underlineColorAndroid="transparent"
          textAlignVertical="center"
          returnKeyType="default"
        />
        <TouchableOpacity
          style={[styles.send, !canSend && styles.sendOff]}
          onPress={() => sendText(input)}
          disabled={!canSend}
          activeOpacity={0.8}
        >
          <Text style={styles.sendTxt}>↑</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },

  header: {
    backgroundColor: C.primary,
    paddingBottom: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  iconTxt: { color: '#fff', fontSize: 28, lineHeight: 30, marginTop: -2, fontWeight: '500' },
  headerAvatar: {
    width: 44, height: 44, borderRadius: 22, marginLeft: 10,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute', right: 0, bottom: 0, width: 12, height: 12, borderRadius: 6,
    backgroundColor: C.green, borderWidth: 2, borderColor: C.primary,
  },
  title: { color: '#fff', fontSize: 17, fontWeight: '700' },
  subtitle: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 1 },

  langWrap: { backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.border },
  langBar: { paddingHorizontal: 12, paddingVertical: 10 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18,
    backgroundColor: '#F3F4F6', marginRight: 8,
  },
  chipOn: { backgroundColor: C.primary },
  chipTxt: { color: C.text, fontWeight: '600', fontSize: 13 },

  listContent: { padding: 14, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 12 },
  rowMine: { justifyContent: 'flex-end' },
  miniAvatar: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: '#E0E7FF',
    alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 18,
  },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  me: { backgroundColor: C.primary, borderBottomRightRadius: 4 },
  bot: {
    backgroundColor: C.white, borderBottomLeftRadius: 4,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  errBubble: { backgroundColor: C.errBg, borderWidth: 1, borderColor: C.errBorder },
  msg: { color: C.text, fontSize: 15, lineHeight: 22 },
  time: { fontSize: 10, color: '#9CA3AF', marginTop: 3, marginHorizontal: 4 },

  speakBtn: {
    marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 12, backgroundColor: '#EEF2FF',
  },
  speakBtnOn: { backgroundColor: C.primary },
  speakTxt: { color: C.primary, fontSize: 12, fontWeight: '600' },
  retryBtn: { marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: '#FEE2E2' },
  retryTxt: { color: C.errText, fontSize: 12, fontWeight: '700' },

  typingRow: { flexDirection: 'row', alignItems: 'center', height: 22, paddingHorizontal: 4 },
  typingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#9CA3AF', marginHorizontal: 3 },

  suggestWrap: { marginTop: 6, marginLeft: 36 },
  suggestLabel: { fontSize: 12, color: C.sub, fontWeight: '600', marginBottom: 8 },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap' },
  suggestChip: {
    backgroundColor: C.white, borderWidth: 1, borderColor: '#C7D2FE',
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, marginRight: 8, marginBottom: 8,
  },
  suggestTxt: { color: C.primary, fontSize: 13, fontWeight: '600' },

  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end',
    paddingHorizontal: 10, paddingTop: 8,
    backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.border,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 110,
    backgroundColor: '#F3F4F6', borderRadius: 22,
    paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 12 : 10, paddingBottom: Platform.OS === 'ios' ? 12 : 10,
    color: C.text, fontSize: 15,
  },
  send: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: C.primary,
    alignItems: 'center', justifyContent: 'center', marginLeft: 8,
  },
  sendOff: { backgroundColor: '#C7D2FE' },
  sendTxt: { color: '#fff', fontSize: 22, fontWeight: '700', marginTop: -2 },
});
