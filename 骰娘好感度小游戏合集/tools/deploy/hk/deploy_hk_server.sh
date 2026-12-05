#!/usr/bin/env bash
# ==============================================================================
# 海豹好感度全体系 · 香港 Ubuntu 24.04 独立服务器一键自动化部署脚本
# 部署组件：Nginx、Certbot (Let's Encrypt SSL)、Redis、FRP Server、Systemd 服务守护
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=================================================================="
echo "  海豹好感度 · 香港网关服务器环境初始化 (Ubuntu 24.04 LTS)"
echo "=================================================================="

# 1. 检查 root 权限
if [[ $EUID -ne 0 ]]; then
   echo "[!] 请使用 root 权限或 sudo 运行此脚本！" 
   exit 1
fi

# 2. 识别系统架构
ARCH=$(uname -m)
case "${ARCH}" in
    x86_64) FRP_ARCH="amd64" ;;
    aarch64|arm64) FRP_ARCH="arm64" ;;
    *) FRP_ARCH="amd64" ;;
esac
echo "[*] 检测到 CPU 架构: ${ARCH} (匹配 FRP 架构: ${FRP_ARCH})"

# 3. 更新系统与必要软件包
echo "[1/6] 更新系统软件包源并安装依赖..."
apt-get update -y
apt-get install -y curl wget git unzip certbot python3-certbot-nginx nginx redis-server net-tools

# 4. 安装配置 FRP Server (v0.61.0+)
FRP_VERSION="0.61.0"
FRP_DIR="/opt/frp"
echo "[2/6] 安装 FRP Server (v${FRP_VERSION})..."

mkdir -p "${FRP_DIR}"

if [[ ! -x "${FRP_DIR}/frps" ]]; then
    TMP_DIR=$(mktemp -d /tmp/frp_install.XXXXXX)
    TAR_FILE="${TMP_DIR}/frp.tar.gz"
    
    URLS=(
        "https://github.com/fatedier/frp/releases/download/v${FRP_VERSION}/frp_${FRP_VERSION}_linux_${FRP_ARCH}.tar.gz"
        "https://ghfast.top/https://github.com/fatedier/frp/releases/download/v${FRP_VERSION}/frp_${FRP_VERSION}_linux_${FRP_ARCH}.tar.gz"
        "https://mirror.ghproxy.com/https://github.com/fatedier/frp/releases/download/v${FRP_VERSION}/frp_${FRP_VERSION}_linux_${FRP_ARCH}.tar.gz"
    )
    
    DOWNLOAD_OK=false
    for URL in "${URLS[@]}"; do
        echo "[*] 正在尝试从以下地址获取 FRP: ${URL}"
        if curl -fSL --connect-timeout 10 --max-time 60 "${URL}" -o "${TAR_FILE}"; then
            DOWNLOAD_OK=true
            break
        elif wget --timeout=15 --tries=2 "${URL}" -O "${TAR_FILE}"; then
            DOWNLOAD_OK=true
            break
        fi
    done

    if [[ "${DOWNLOAD_OK}" != "true" ]]; then
        echo "[!] FRP 下载失败，请检查服务器网络，或手动下载并放置 frps 至 ${FRP_DIR}/frps"
        rm -rf "${TMP_DIR}"
        exit 1
    fi

    tar -zxvf "${TAR_FILE}" -C "${TMP_DIR}"
    EXTRACTED_DIR=$(find "${TMP_DIR}" -maxdepth 1 -type d -name "frp_*" | head -n 1)
    if [[ -n "${EXTRACTED_DIR}" && -f "${EXTRACTED_DIR}/frps" ]]; then
        cp "${EXTRACTED_DIR}/frps" "${FRP_DIR}/frps"
        chmod +x "${FRP_DIR}/frps"
    else
        echo "[!] 解压后未能定位到 frps 二进制文件！"
        rm -rf "${TMP_DIR}"
        exit 1
    fi
    rm -rf "${TMP_DIR}"
fi

# 复制或生成配置文件
if [[ -f "${SCRIPT_DIR}/frps.toml" ]]; then
    echo "[*] 检测到同目录下的 frps.toml，已复制至 ${FRP_DIR}/frps.toml"
    cp "${SCRIPT_DIR}/frps.toml" "${FRP_DIR}/frps.toml"
elif [[ ! -f "${FRP_DIR}/frps.toml" ]]; then
    echo "[*] 生成默认 ${FRP_DIR}/frps.toml 配置文件..."
    cat << 'EOF' > "${FRP_DIR}/frps.toml"
bindPort = 7000
auth.method = "token"
auth.token = "AirSomethingSpecial2026"
transport.tcpMux = true
transport.heartbeatTimeout = 90
EOF
fi

# 5. 创建 FRP Server Systemd 服务守护
echo "[3/6] 配置 FRP Server 系统服务守护..."
cat << 'EOF' > /etc/systemd/system/frps.service
[Unit]
Description=FRP Server Service
After=network.target syslog.target
Wants=network.target

[Service]
Type=simple
User=root
Restart=always
RestartSec=5s
ExecStart=/opt/frp/frps -c /opt/frp/frps.toml --strict-config=false
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable frps
systemctl restart frps

sleep 2
if systemctl is-active --quiet frps; then
    echo "[✓] FRP Server 服务启动成功并已设为开机自启！"
else
    echo "[!] FRP Server 启动失败，最近诊断日志如下："
    journalctl -u frps -n 25 --no-pager || true
fi

# 6. 配置 Redis 服务
echo "[4/6] 启动 Redis 会话缓存服务..."
systemctl enable redis-server
systemctl restart redis-server
if systemctl is-active --quiet redis-server; then
    echo "[✓] Redis 服务运行正常！"
fi

# 7. 配置 Nginx
echo "[5/6] 部署 Nginx 站点配置..."
if [[ -f "${SCRIPT_DIR}/nginx_site.conf" ]]; then
    cp "${SCRIPT_DIR}/nginx_site.conf" /etc/nginx/sites-available/sealdice.conf
    # 若证书尚不存在，先提示用户通过 certbot 生成
    if nginx -t -c /etc/nginx/sites-available/sealdice.conf 2>/dev/null; then
        ln -sf /etc/nginx/sites-available/sealdice.conf /etc/nginx/sites-enabled/
        rm -f /etc/nginx/sites-enabled/default
        systemctl restart nginx || true
        echo "[✓] Nginx 站点配置已生效！"
    else
        echo "[*] Nginx 站点配置依赖 SSL 证书。请在完成域名解析后运行 certbot 申请证书并启用站点。"
    fi
fi

systemctl enable nginx
systemctl restart nginx || true

# 8. 状态总览
echo "[6/6] 状态检查与验证..."
echo "------------------------------------------------------------------"
echo "FRP 版本: $(${FRP_DIR}/frps --version 2>/dev/null || echo '未获取到')"
echo "FRP 状态: $(systemctl is-active frps)"
echo "Redis 状态: $(systemctl is-active redis-server)"
echo "Nginx 状态: $(systemctl is-active nginx)"
echo "当前监听的关键端口："
netstat -tlpn 2>/dev/null | grep -E ':(7000|80|443|6379)\b' || ss -tlpn 2>/dev/null | grep -E ':(7000|80|443|6379)\b' || true
echo "------------------------------------------------------------------"

if ss -tlpn 2>/dev/null | grep -q ":7000\b" || netstat -tlpn 2>/dev/null | grep -q ":7000\b"; then
    echo "[✓] 核心穿透端口 7000 正在监听中！(FRP 握手信道正常)"
else
    echo "[!] 警告：7000 端口未被监听！正在输出 frps 实时日志以定位原因："
    journalctl -u frps -n 25 --no-pager || true
fi
echo "🎉 香港网关服务初始化完成！"
echo "下一步操作提醒："
echo "1. 检查 /opt/frp/frps.toml 中的 auth.token 是否与大陆端一致 (当前默认: AirSomethingSpecial2026)；"
echo "2. 修改 /etc/nginx/sites-available/sealdice.conf 中的域名为真实域名；"
echo "3. 运行 'certbot --nginx -d airspecial.de5.net' 获取并配置免费 SSL 证书；"
echo "4. 确保香港服务器云控制台安全组已开放 7000、80、443 端口。"
echo "=================================================================="
