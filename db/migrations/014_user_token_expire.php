<?php

return static function (PDO $pdo, Schema $schema): void {
    if (!$schema->tableExists('user')) {
        return;
    }

    $schema->addColumn('user', 'token_expire', null, 'INT NULL');

    $ttl = 604800;
    $pdo->exec(
        "UPDATE `user` SET `token_expire` = UNIX_TIMESTAMP() + {$ttl} " .
        "WHERE `token` IS NOT NULL AND `token` <> '' AND (`token_expire` IS NULL OR `token_expire` = 0)"
    );
};
