import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import 'api_service.dart';

class AiAssistantScreen extends StatefulWidget {
  const AiAssistantScreen({super.key});
  @override
  State<AiAssistantScreen> createState() => _AiAssistantScreenState();
}

class _AiAssistantScreenState extends State<AiAssistantScreen> {
  static const _teal = Color(0xFF176B70);
  static const _navy = Color(0xFF10243A);
  static const _pale = Color(0xFFF5F8F7);
  final _input = TextEditingController();
  final _scroll = ScrollController();
  final List<Map<String, String>> _messages = [];
  bool _sending = false;
  bool _includeHealth = false;
  Map<String, String>? _image;
  String? _imageName;

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _pickImage() async {
    final file = await FilePicker.pickFile(type: FileType.image);
    if (file == null || !mounted) return;
    final size = await file.length();
    if (!mounted) return;
    if (size == null || size > 3500000) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Choose an image under 3.5 MB.')),
      );
      return;
    }
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    final ext = (file.extension ?? '').toLowerCase();
    final mime = switch (ext) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'webp' => 'image/webp',
      _ => '',
    };
    if (mime.isEmpty || bytes.length > 3500000) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Choose a JPG, PNG or WebP image under 3.5 MB.'),
        ),
      );
      return;
    }
    setState(() {
      _image = {'data': 'data:$mime;base64,${base64Encode(bytes)}'};
      _imageName = file.name;
    });
  }

  Future<void> _send([String? suggested]) async {
    final text = (suggested ?? _input.text).trim();
    if ((text.isEmpty && _image == null) || _sending) return;
    final history = _messages.map((m) => Map<String, String>.from(m)).toList();
    final attachedImage = _image;
    final shownText = text.isEmpty
        ? 'Please help me understand this image.'
        : text;
    setState(() {
      _messages.add({
        'role': 'user',
        'content': attachedImage == null
            ? shownText
            : '$shownText\n[Image: $_imageName]',
      });
      _sending = true;
      _input.clear();
      _image = null;
      _imageName = null;
    });
    _jumpToBottom();
    try {
      final result = await ApiService.askCareAssistant(
        message: text,
        history: history,
        includeHealthContext: _includeHealth,
        image: attachedImage,
      );
      if (!mounted) return;
      setState(
        () => _messages.add({
          'role': 'assistant',
          'content': (result['reply'] ?? '').toString(),
        }),
      );
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _messages.add({
          'role': 'assistant',
          'content':
              'I could not connect just now. ${e.toString().replaceFirst('Exception: ', '')}',
        }),
      );
    } finally {
      if (mounted) {
        setState(() => _sending = false);
        _jumpToBottom();
      }
    }
  }

  void _jumpToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _pale,
    appBar: AppBar(
      backgroundColor: Colors.white,
      title: const Row(
        children: [
          CircleAvatar(
            backgroundColor: Color(0xFFE7F5F0),
            child: Icon(Icons.auto_awesome, color: _teal),
          ),
          SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'MediHome AI',
                style: TextStyle(
                  color: _navy,
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                ),
              ),
              Text(
                'Care assistant',
                style: TextStyle(color: Colors.black54, fontSize: 11),
              ),
            ],
          ),
        ],
      ),
      actions: [
        IconButton(
          tooltip: 'New conversation',
          onPressed: _sending ? null : () => setState(_messages.clear),
          icon: const Icon(Icons.add_comment_outlined, color: _teal),
        ),
      ],
    ),
    body: Column(
      children: [
        Container(
          color: Colors.white,
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Ask about symptoms, medicines, prevention or preparing for a clinic visit.',
                style: TextStyle(color: Colors.black54, fontSize: 12),
              ),
              CheckboxListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                activeColor: _teal,
                value: _includeHealth,
                onChanged: (v) => setState(() => _includeHealth = v == true),
                title: const Text(
                  'Use my medical history for this chat',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: _navy,
                  ),
                ),
                subtitle: const Text(
                  'Optional. Only selected health records and active prescriptions are shared.',
                  style: TextStyle(fontSize: 10),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _messages.isEmpty
              ? ListView(
                  padding: const EdgeInsets.all(18),
                  children: [
                    const SizedBox(height: 20),
                    const Icon(
                      Icons.health_and_safety_rounded,
                      size: 58,
                      color: _teal,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'How can I help you today?',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: _navy,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 18),
                    for (final prompt in [
                      'What could cause a persistent headache?',
                      'How can I prepare for a doctor appointment?',
                      'What should I know about managing a fever?',
                      'When should I seek urgent medical help?',
                    ])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 9),
                        child: OutlinedButton(
                          onPressed: _sending ? null : () => _send(prompt),
                          style: OutlinedButton.styleFrom(
                            alignment: Alignment.centerLeft,
                            padding: const EdgeInsets.all(14),
                            side: const BorderSide(color: Color(0xFFDCE8E3)),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: Text(
                            prompt,
                            style: const TextStyle(color: _navy, fontSize: 12),
                          ),
                        ),
                      ),
                  ],
                )
              : ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.all(16),
                  itemCount: _messages.length + (_sending ? 1 : 0),
                  itemBuilder: (context, index) {
                    if (index == _messages.length) {
                      return const Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(
                          padding: EdgeInsets.all(12),
                          child: SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: _teal,
                            ),
                          ),
                        ),
                      );
                    }
                    final item = _messages[index];
                    final mine = item['role'] == 'user';
                    return Align(
                      alignment: mine
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: Container(
                        constraints: BoxConstraints(
                          maxWidth: MediaQuery.sizeOf(context).width * .84,
                        ),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 11,
                        ),
                        decoration: BoxDecoration(
                          color: mine ? _teal : Colors.white,
                          borderRadius: BorderRadius.only(
                            topLeft: const Radius.circular(16),
                            topRight: const Radius.circular(16),
                            bottomLeft: Radius.circular(mine ? 16 : 4),
                            bottomRight: Radius.circular(mine ? 4 : 16),
                          ),
                          border: mine
                              ? null
                              : Border.all(color: const Color(0xFFE4ECE8)),
                        ),
                        child: Text(
                          item['content'] ?? '',
                          style: TextStyle(
                            color: mine ? Colors.white : _navy,
                            fontSize: 13,
                            height: 1.45,
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
        Container(
          padding: EdgeInsets.fromLTRB(
            12,
            9,
            12,
            MediaQuery.paddingOf(context).bottom + 10,
          ),
          color: Colors.white,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              IconButton(
                tooltip: 'Attach an image',
                onPressed: _sending ? null : _pickImage,
                icon: const Icon(Icons.image_outlined, color: _teal),
              ),
              Expanded(
                child: TextField(
                  controller: _input,
                  minLines: 1,
                  maxLines: 5,
                  textCapitalization: TextCapitalization.sentences,
                  onSubmitted: (_) => _send(),
                  decoration: InputDecoration(
                    hintText: 'Ask MediHome...',
                    filled: true,
                    fillColor: _pale,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 15,
                      vertical: 12,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(22),
                      borderSide: BorderSide.none,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                onPressed: _sending ? null : () => _send(),
                style: IconButton.styleFrom(
                  backgroundColor: _teal,
                  foregroundColor: Colors.white,
                ),
                icon: const Icon(Icons.send_rounded),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}
