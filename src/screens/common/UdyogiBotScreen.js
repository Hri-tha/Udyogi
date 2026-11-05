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
import { MaterialCommunityIcons } from '@expo/vector-icons';
import GradientView from '../../components/GradientView';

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
  primaryDark: '#1e40af',
  bg: '#F4F6FB',
  white: '#FFFFFF',
  text: '#111827',
  sub: '#6B7280',
  border: '#E5E7EB',
  green: '#22C55E',
  errBg: '#FEF2F2',
  errBorder: '#FECACA',
  errText: '#B91C1C',
};

const SUGGESTION_ICONS = ['briefcase-plus-outline', 'clipboard-check-outline', 'wallet-outline', 'map-marker-radius-outline'];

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

function BotAvatar({ size = 28 }) {
  return (
    <View style={[styles.miniAvatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <MaterialCommunityIcons name="robot-outline" size={size * 0.6} color={C.primary} />
    </View>
  );
}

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
    const speaking = speakingId === item.id;
    return (
      <View style={[styles.row, mine && styles.rowMine]}>
        {!mine && <BotAvatar />}
        <View style={{ maxWidth: '80%' }}>
          <View style={[styles.bubble, mine ? styles.me : styles.bot, item.isError && styles.errBubble]}>
            <Text style={[styles.msg, mine && { color: '#fff' }, item.isError && { color: C.errText }]}>{item.content}</Text>
            {!mine && !item.isError && (
              <TouchableOpacity
                onPress={() => (speaking ? stopSpeaking() : speak(item.id, item.content))}
                style={[styles.speakBtn, speaking && styles.speakBtnOn]}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name={speaking ? 'stop' : 'volume-high'} size={14} color={speaking ? '#fff' : C.primary} />
                <Text style={[styles.speakTxt, speaking && { color: '#fff' }]}>{speaking ? 'Stop' : 'Listen'}</Text>
              </TouchableOpacity>
            )}
            {item.isError && (
              <TouchableOpacity onPress={() => sendText(lastTextRef.current, { retry: true })} style={styles.retryBtn} activeOpacity={0.8}>
                <MaterialCommunityIcons name="refresh" size={14} color={C.errText} />
                <Text style={styles.retryTxt}>Try again</Text>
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

      {/* Header (title row + language chips live together on the gradient) */}
      <GradientView
        colors={[C.primary, C.primaryDark]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 10 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <MaterialCommunityIcons name="chevron-left" size={28} color="#fff" />
          </TouchableOpacity>

          <View style={styles.headerAvatar}>
            <MaterialCommunityIcons name="robot-outline" size={26} color="#fff" />
            <View style={styles.onlineDot} />
          </View>

          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.title} numberOfLines={1}>Udyogi Assistant</Text>
            <Text style={styles.subtitle} numberOfLines={1}>Online • replies in {lang.label}</Text>
          </View>

          <TouchableOpacity
            onPress={() => { if (voiceOn) stopSpeaking(); setVoiceOn(!voiceOn); }}
            style={styles.iconBtn}
            accessibilityLabel={voiceOn ? 'Turn voice off' : 'Turn voice on'}
          >
            <MaterialCommunityIcons name={voiceOn ? 'volume-high' : 'volume-off'} size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.langBar} keyboardShouldPersistTaps="handled">
          {LANGS.map((l) => {
            const on = lang.code === l.code;
            return (
              <TouchableOpacity key={l.code} onPress={() => changeLang(l)} style={[styles.chip, on && styles.chipOn]} activeOpacity={0.85}>
                <Text style={[styles.chipTxt, on && { color: C.primary }]}>{l.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </GradientView>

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
        ListHeaderComponent={<Text style={styles.dayLabel}>Today</Text>}
        ListFooterComponent={
          <View>
            {showSuggestions && (
              <View style={styles.suggestWrap}>
                <Text style={styles.suggestLabel}>Quick questions</Text>
                {suggestions.map((sug, i) => (
                  <TouchableOpacity key={sug} style={styles.suggestCard} onPress={() => sendText(sug)} activeOpacity={0.85}>
                    <View style={styles.suggestIcon}>
                      <MaterialCommunityIcons name={SUGGESTION_ICONS[i % SUGGESTION_ICONS.length]} size={18} color={C.primary} />
                    </View>
                    <Text style={styles.suggestTxt} numberOfLines={2}>{sug}</Text>
                    <MaterialCommunityIcons name="chevron-right" size={20} color="#9CA3AF" />
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {loading && (
              <View style={styles.row}>
                <BotAvatar />
                <View style={[styles.bubble, styles.bot]}><TypingDots /></View>
              </View>
            )}
          </View>
        }
      />

      {/* Input bar */}
      <View style={[styles.inputBar, { paddingBottom: kbVisible ? 10 : Math.max(insets.bottom, 10) }]}>
        <View style={styles.inputWrap}>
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
            <MaterialCommunityIcons name="arrow-up" size={22} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },

  header: {
    paddingBottom: 14,
    paddingHorizontal: 12,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  headerAvatar: {
    width: 46, height: 46, borderRadius: 23, marginLeft: 10,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute', right: -1, bottom: -1, width: 13, height: 13, borderRadius: 7,
    backgroundColor: C.green, borderWidth: 2, borderColor: C.primary,
  },
  title: { color: '#fff', fontSize: 17, fontWeight: '800' },
  subtitle: { color: 'rgba(255,255,255,0.82)', fontSize: 12, marginTop: 1 },

  langBar: { paddingTop: 14, paddingRight: 4 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.16)', marginRight: 8,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)',
  },
  chipOn: { backgroundColor: '#fff', borderColor: '#fff' },
  chipTxt: { color: '#fff', fontWeight: '700', fontSize: 13 },

  listContent: { padding: 14, paddingBottom: 8 },
  dayLabel: { alignSelf: 'center', fontSize: 11, color: '#6B7280', fontWeight: '600', backgroundColor: '#E5E9F2', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, marginBottom: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 12 },
  rowMine: { justifyContent: 'flex-end' },
  miniAvatar: {
    backgroundColor: '#E0E7FF',
    alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 18,
  },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  me: {
    backgroundColor: C.primary, borderBottomRightRadius: 6,
    shadowColor: C.primary, shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  bot: {
    backgroundColor: C.white, borderBottomLeftRadius: 6,
    borderWidth: 1, borderColor: '#EEF0F5',
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  errBubble: { backgroundColor: C.errBg, borderWidth: 1, borderColor: C.errBorder },
  msg: { color: C.text, fontSize: 15, lineHeight: 22 },
  time: { fontSize: 10, color: '#9CA3AF', marginTop: 3, marginHorizontal: 4 },

  speakBtn: {
    marginTop: 8, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: '#EEF2FF',
  },
  speakBtnOn: { backgroundColor: C.primary },
  speakTxt: { color: C.primary, fontSize: 12, fontWeight: '700', marginLeft: 5 },
  retryBtn: {
    marginTop: 8, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: '#FEE2E2',
  },
  retryTxt: { color: C.errText, fontSize: 12, fontWeight: '700', marginLeft: 5 },

  typingRow: { flexDirection: 'row', alignItems: 'center', height: 22, paddingHorizontal: 4 },
  typingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#9CA3AF', marginHorizontal: 3 },

  suggestWrap: { marginTop: 6 },
  suggestLabel: { fontSize: 12, color: C.sub, fontWeight: '700', marginBottom: 10, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.6 },
  suggestCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.white, borderRadius: 16, padding: 12, marginBottom: 10,
    borderWidth: 1, borderColor: '#E8ECF4',
    shadowColor: '#1A1D2E', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  suggestIcon: {
    width: 36, height: 36, borderRadius: 12, backgroundColor: '#EEF2FF',
    alignItems: 'center', justifyContent: 'center', marginRight: 12,
  },
  suggestTxt: { flex: 1, color: C.text, fontSize: 14, fontWeight: '600' },

  inputBar: {
    paddingHorizontal: 12, paddingTop: 10,
    backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.border,
  },
  inputWrap: {
    flexDirection: 'row', alignItems: 'flex-end',
    backgroundColor: '#F3F4F6', borderRadius: 26,
    paddingLeft: 16, paddingRight: 5, paddingVertical: 5,
    borderWidth: 1, borderColor: '#E5E7EB',
  },
  input: {
    flex: 1, minHeight: 38, maxHeight: 110,
    paddingTop: Platform.OS === 'ios' ? 9 : 7, paddingBottom: Platform.OS === 'ios' ? 9 : 7,
    color: C.text, fontSize: 15,
  },
  send: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: C.primary,
    alignItems: 'center', justifyContent: 'center', marginLeft: 8,
  },
  sendOff: { backgroundColor: '#C7D2FE' },
});