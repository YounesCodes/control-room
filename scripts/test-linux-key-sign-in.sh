#!/usr/bin/env bash
set -euo pipefail

# The runner is disposable. Bind sshd only to loopback, give a throwaway
# account a random password, and run the key sign-in journey with and without
# ssh-agent.
fixture_dir="$(mktemp -d)"
account=crkeysignin
sshd_pid=""
cleanup() {
  status=$?
  if [[ "$status" -ne 0 && -f "$fixture_dir/sshd.log" ]]; then
    sudo cat "$fixture_dir/sshd.log"
  fi
  if [[ -n "$sshd_pid" ]]; then sudo kill "$sshd_pid" 2>/dev/null || true; fi
  if [[ -n "${SSH_AGENT_PID:-}" ]]; then ssh-agent -k >/dev/null 2>&1 || true; fi
  sudo userdel -r "$account" 2>/dev/null || true
  rm -rf "$fixture_dir"
}
trap cleanup EXIT
chmod 755 "$fixture_dir"
password="cr-$(openssl rand -hex 16)"
sudo useradd --create-home --shell /bin/bash "$account"
printf '%s:%s\n' "$account" "$password" | sudo chpasswd
ssh-keygen -q -t ed25519 -N '' -f "$fixture_dir/host_key"
cat > "$fixture_dir/sshd_config" <<EOF
Port 22346
ListenAddress 127.0.0.1
HostKey $fixture_dir/host_key
PidFile $fixture_dir/sshd.pid
PasswordAuthentication yes
KbdInteractiveAuthentication no
PubkeyAuthentication yes
UsePAM yes
AllowUsers $account
Subsystem sftp internal-sftp
EOF
sudo mkdir -p /run/sshd
sudo /usr/sbin/sshd -f "$fixture_dir/sshd_config" -E "$fixture_dir/sshd.log"
sshd_pid="$(cat "$fixture_dir/sshd.pid")"

export CONTROL_ROOM_KEY_SIGN_IN_HOST=127.0.0.1
export CONTROL_ROOM_KEY_SIGN_IN_PORT=22346
export CONTROL_ROOM_KEY_SIGN_IN_USER="$account"
export CONTROL_ROOM_KEY_SIGN_IN_PASSWORD="$password"
export CONTROL_ROOM_KEY_SIGN_IN_HOST_FILE="/home/$account/.ssh/authorized_keys"

echo "Key sign-in without ssh-agent"
env -u SSH_AUTH_SOCK -u SSH_AGENT_PID bash scripts/test-linux-wdio.sh --spec e2e/key-sign-in.spec.ts

echo "Key sign-in with ssh-agent"
eval "$(ssh-agent -s)" >/dev/null
bash scripts/test-linux-wdio.sh --spec e2e/key-sign-in.spec.ts
