import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;

import 'api_service.dart';

class MobileCallScreen extends StatefulWidget {
  const MobileCallScreen({
    super.key,
    required this.socket,
    required this.peerId,
    required this.peerName,
    required this.kind,
    this.incomingOffer,
    this.initialCandidates = const [],
  });
  final IO.Socket socket;
  final int peerId;
  final String peerName;
  final String kind;
  final Map<String, dynamic>? incomingOffer;
  final List<Map<String, dynamic>> initialCandidates;
  @override
  State<MobileCallScreen> createState() => _MobileCallScreenState();
}

class _MobileCallScreenState extends State<MobileCallScreen> {
  WebViewController? controller;
  bool loading = true, closing = false;
  String? error;
  @override
  void initState() {
    super.initState();
    unawaited(_prepare());
  }

  Future<void> _prepare() async {
    try {
      final requested = <Permission>[
        Permission.microphone,
        if (widget.kind == 'video') Permission.camera,
      ];
      final permissions = await requested.request();
      if (permissions.values.any((p) => !p.isGranted))
        throw Exception('Allow microphone access in Android settings.');
      final details = await ApiService.socketConnectionDetails();
      if (closing) return;
      final web = WebViewController();
      await web.setJavaScriptMode(JavaScriptMode.unrestricted);
      await web.setBackgroundColor(const Color(0xFF071B17));
      await web.setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) async {
            if (closing) return;
            final config = <String, dynamic>{
              'token': details['token'],
              'peerId': widget.peerId,
              'peerName': widget.peerName,
              'kind': widget.kind,
              if (widget.incomingOffer != null)
                'incomingOffer': widget.incomingOffer,
              'initialCandidates': widget.initialCandidates,
            };
            try {
              await web.runJavaScript(
                'window.MediHomeCall.configure(${jsonEncode(config)});',
              );
              if (mounted) setState(() => loading = false);
            } catch (e) {
              if (mounted)
                setState(() {
                  error = 'Could not start call: $e';
                  loading = false;
                });
            }
          },
          onWebResourceError: (e) {
            if (e.isForMainFrame == true && mounted && !closing)
              setState(() {
                error = 'Could not load call engine: ${e.description}';
                loading = false;
              });
          },
        ),
      );
      if (web.platform is AndroidWebViewController) {
        final android = web.platform as AndroidWebViewController;
        await android.setOnPlatformPermissionRequest((request) async {
          if (closing) {
            await request.deny();
            return;
          }
          final mic = request.types.contains(
            WebViewPermissionResourceType.microphone,
          );
          final camera = request.types.contains(
            WebViewPermissionResourceType.camera,
          );
          final checks = <Permission>[
            if (mic) Permission.microphone,
            if (camera) Permission.camera,
          ];
          final allowed =
              checks.isEmpty ||
              (await checks.request()).values.every((p) => p.isGranted);
          if (allowed) {
            await request.grant();
          } else {
            await request.deny();
            if (mounted)
              setState(
                () => error = 'Android denied microphone or camera access.',
              );
          }
        });
      }
      if (mounted) setState(() => controller = web);
      await web.loadRequest(Uri.parse('${details['url']}/mobile-call.html'));
    } catch (e) {
      if (mounted)
        setState(() {
          error = e.toString().replaceFirst('Exception: ', '');
          loading = false;
        });
    }
  }

  Future<void> _end() async {
    if (closing) return;
    closing = true;
    try {
      await controller?.runJavaScript(
        'window.MediHomeCallEnd && window.MediHomeCallEnd();',
      );
    } catch (_) {}
    if (mounted) Navigator.of(context).maybePop();
  }

  @override
  void dispose() {
    closing = true;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFF071B17),
    appBar: AppBar(
      backgroundColor: const Color(0xFF071B17),
      foregroundColor: Colors.white,
      title: const Text('MediHome call'),
      leading: IconButton(
        onPressed: _end,
        icon: const Icon(Icons.keyboard_arrow_down_rounded),
      ),
      actions: [
        IconButton(
          onPressed: _end,
          tooltip: 'End call',
          icon: const Icon(Icons.call_end_rounded, color: Colors.redAccent),
        ),
      ],
    ),
    body: Stack(
      children: [
        if (controller != null) WebViewWidget(controller: controller!),
        if (loading)
          const Center(
            child: CircularProgressIndicator(color: Color(0xFF18A999)),
          ),
        if (error != null)
          Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    Icons.error_outline,
                    color: Colors.orangeAccent,
                    size: 42,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white),
                  ),
                  const SizedBox(height: 18),
                  FilledButton(
                    onPressed: _end,
                    child: const Text('Close call'),
                  ),
                ],
              ),
            ),
          ),
      ],
    ),
  );
}
